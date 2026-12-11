# Miami waterfront geometry research handoff 6c

December 11, 2026. This research follows 5c at `88f3882b` and is on `codex/miami-specs-6c`. The additions are keyed to inherited records. In geometry files that use the project frame, coordinates are metres east and south of easting 587042.3982486561 and northing 2851015.7623790684 in EPSG:26917. Heights use metres NAVD88 unless a source datum is named. Working allowances reflect source and interpretation limits. Blank quantitative fields mark unresolved observations. Source vintages matter on active works and recently rebuilt structures.

## 1. Seawall crests

The [v4 crest data](water/seawall-crests-additions-v4.geojson) contain 161 image-checked cap traces from the 2021 point cloud, totaling 2,209.40 m of traced geometry, and seven shoreline reclassifications. Thirty-seven previously open hard-wall reaches gained measured intervals covering 492.57 m. The [990-row audit](water/seawall-crest-audit-v4.csv) covers all 586 open hard-wall reaches, all 357 ±0.45 m estimates and all 40 inherited values below 0.60 m NAVD88. Of the 40 low values, ten were remeasured, seven mapped alignments were classified as non-wall and 23 remain unresolved. The new traces remeasured portions of 110 inherited proxy reaches. Seven proxies were withdrawn on reclassified alignments, and 240 received no qualified update.

| Area | Hard-wall length | Length with any crest | Length at working ±0.20 m or better |
| --- | ---: | ---: | ---: |
| Brickell Key | 1,030.55 m | 39.64 m (3.85%) | 19.82 m (1.92%) |
| South Beach Bay | 2,814.98 m | 919.07 m (32.65%) | 627.85 m (22.30%) |
| Venetian | 9,581.76 m | 3,956.73 m (41.29%) | 2,082.25 m (21.73%) |
| All reviewed shores | 23,208.69 m | 12,294.27 m (52.97%) | 6,950.35 m (29.95%) |

The comparable 5c baseline had 11,939.28 m with any crest (51.14%) and 4,921.20 m (21.08%) with a working allowance of ±0.20 m or better. These metrics use geometric lengths of inherited vertical seawalls, bulkheads and quays. The revised denominator removes 137.58 m of mapped fringes and riprap. Inherited values retain their reach-level attribution, and new values apply from the first to last accepted station on the parent. The 80% target remains open. Approximately 10.91 km of the reviewed hard-wall denominator still lacks any crest, and 16.26 km lacks a crest at the requested working precision. [Coverage table](water/seawall-crest-coverage-v4.csv), [LiDAR and image method](method/seawall-cap-strips-v4.md).

Brickell Key has nine inboard crest traces covering 104.77 m behind mapped riprap, plus one repeat measurement on an inherited hard-wall interval. The [permit-aligned companion](water/brickell-key-permit-aligned-cap-strips.csv) adds ten strips across three sections, including two new 1.646 m NAVD88 section controls and one repeat of the 5c coping area. The [50 permit stations](water/brickell-key-permit-stations.csv) independently constrain the lateral search. Inboard observations are separate from the mapped hard-wall denominator. The November 2026 USACE notice gives +6.0 ft NAVD88 for proposed work. The current reconstructed cap and active former hotel frontage require newer as-built elevations. [Permit interpretation](method/brickell-key-permit-control.md), [Permit-aligned strip method](method/brickell-key-permit-aligned-cap-method.md).

## 2. Wall attributes

The [width observations](water/seawall-cap-widths-v4.csv) add 34 locations with visible cap widths of 0.64–1.48 m, increasing width evidence from 13 to 47 references. Each width is local to three image transects and carries a working allowance of ±0.35 m or ±0.40 m depending on source imagery.

The [material crosswalk](water/seawall-face-material-v4.csv) adds concrete-face evidence to 37 inherited Brickell Key hard-wall reaches covering 733.28 m and nine inboard traces. The material applies to the surveyed wall or historic hotel frontage and leaves the rock toe as a separate shoreline feature. The [railing register](water/seawall-railing-evidence-v4.csv) documents post-and-chain at mainland Brickell Bay Drive and prior railings at three South Beach street ends. The exact endpoints and December 2026 status remain open, so the comparable reach-level railing count remains one. [Attribute method and sources](method/seawall-attributes-v4.md).

## 3. Bridge clearances and deck elevations

The December 9 owner update reported work on two remaining Signature Bridge arches and concrete pours for the westbound deck over NE 2nd Avenue and Biscayne Boulevard. FDOT and GMX list late 2029 as the anticipated completion of the overall project. The [structure inventory crosswalk](crossings/signature-bridge-inventory-v4.csv) distinguishes the older bridges, temporary structures and already-open segmental approaches from the six-arch bridge. The finished Signature structure IDs, minimum low-member clearance and NAVD88 soffit remain open. [December 9 construction update](https://i395-miami.com/weekly-alerts/weekly-project-update-i-395-s-r-836-i-95-design-build-project-december-9-2026/), [owner project overview](https://i395-miami.com/the-project/).

The [18 interstate deck medians](crossings/interstate-deck-controls-v4.csv) range from 8.659 to 24.677 m NAVD88 in the 2021 LiDAR. The I‑95 Miami River deck medians are 24.677 m southbound and 24.337 m northbound. Its separately charted Coast Pilot passage gives 22.920 m derived NAVD88 soffit, while the ENC gives 22.860 m for the charted scope. The [soffit observations](crossings/interstate-soffit-observations-v4.csv) preserve those differences, roadway clearances without a surveyed reference elevation, and the legacy SR 836 river crossing just west of the grid. The newer double-deck SR 836 roadway remains under construction.

The [Venetian archive readout](crossings/venetian-fixed-drawing-spans-v4.csv) covers 37 drawn spans across all ten fixed structures. Thirty-one spans have a readable MHW reference. The lowest sampled shoulders in the drawing plane range from 0.224 to 0.671 m above drawn MHW. The shoulders are near structural supports and may lie outside usable water width. Bridges 9 and 11 supply relative arch drops only. The archived sections leave the across-deck and in-water minimum, attachments, and post-rehab conditions open. The 5c center-span datum remains separately available. [Interstate and Venetian methods](method/interstate-and-venetian-bridge-method-v4.md).

The [Rickenbacker West table](crossings/rickenbacker-west-drawing-spans-v4.csv) traces both 13-span elevations. The lowest plotted girder point is about 2.30 m above MHW (2.34–2.35 m NAVD88), with a ±0.40 m working allowance. The last fully interior spans reach 2.34 m above MHW. The profile and nominal bent spacings support drawing-scale geometry. The paired as-built clear width and full-width minimum remain open, including any low attachments or pier-cap encroachment. [Drawing method](method/rickenbacker-west-drawing-spans-v4.md).

## 4. Tunnel portal headwalls

The [headwall register](islands/dodge-island-portmiami/tunnel-portal-headwalls-v4.csv) ties four crest sectors to same-cross-section flanking roadway patches and separates the lower support roofs. The high classified returns belong to the tall exterior portal facades. Watson's cap sectors are 25.613–25.983 m NAVD88 and rise 22.630–23.350 m above flanking road grade. Dodge's are 25.864–26.254 m NAVD88 and rise 22.970–23.216 m above flanking road grade. The 2021 class-6 support roof medians are 14.363 m and 12.944 m NAVD88 respectively.

The previous roughly 29 m relief used the depressed approach pavement. The new table keeps measured pavement in the exposed trench, estimated pavement at the facade plane, and surrounding grade as distinct references. The grade-relative heights carry a ±0.35 m working allowance. The physical header underside above either bore and the surveyed pavement at the exact threshold remain open. [Surface controls](islands/dodge-island-portmiami/tunnel-portal-surface-controls-v4.csv), [Measurement method](method/tunnel-portal-headwalls-v4.md), [Architect's exterior record](https://arquitectonica.com/architecture/project/portmiami-tunnel/).

## 5. PortMiami

December 5 and 7 Sentinel-2 imagery shows a bright, rectilinear surface at Terminal G consistent with roof or deck work. Installed floor count, construction crane count, wall enclosure and top elevation remain open. The county's current schedule links the new terminal and Berth 1 to December 2027 and lists two passenger boarding bridges planned for October 2027. [Terminal G observations and sources](islands/dodge-island-portmiami/port-construction-cargo-and-ships-v4.md).

The [58 cap-area station tests](islands/dodge-island-portmiami/berth-cap-observations-v4.csv) use NOAA 2023 imagery to move the sample edge 6.12–14.40 m landward of the inherited berth chords and the 2021 point cloud to measure 24 retained historical controls. The per-berth station medians are 1.895 m NAVD88 at berth 4 (17 stations), 1.943 m at berth 5 (4), and 1.751 m at berth 6 (3), with a working vertical uncertainty of ±0.35 m. Sparse samples and construction vintage limit application to the individual historical edge stations. The [six-berth disposition](islands/dodge-island-portmiami/berth-cap-status-v4.csv) leaves current physical cap elevations open for all six berths. The established 2021 cloud predates the installed berths 8 and 9 bulkhead. Berth 10 remains in design, permitting and early work documentation. Its public grant describes an elevation of up to +13 ft NGVD for the proposed system. [Cap method](method/berth-cap-observations-v4.md), [North Bulkhead project](https://www.miamidade.gov/apps/BOCC/GovAction/legislativeitem/262112), [Berth 10 design and grant scope](https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2026/261787.pdf#page=95).

[December 5 storage polygons](islands/dodge-island-portmiami/cargo-yard-blocks-v4.geojson) cover nine broad visible groups, totaling about 33.5 ha. November 15 imagery corroborates their general positions. A 20–30 m edge allowance reflects the 10 m source pixels. Row-level polygons and an operator block inventory remain open.

The [crane crosswalk](islands/dodge-island-portmiami/crane-rail-positions-v4.csv) identifies and orders all 13 units on the February 2026 county schematic. Coherent rail order permits three inferred November 2025 coordinate joins on W6. Ten coordinate joins and actual December positions remain open. The operator's listed wharves differ from the county schematic for C9 and C14.

The [ship register](islands/dodge-island-portmiami/typical-ships-v4.csv) records a nominal published 73 m for Icon of the Seas, with loading and mast configuration unspecified. Other publications provide low-confidence or ambiguously defined values for Carnival Conquest, MSC World America and Scarlet Lady. Verified operational air drafts remain open for all seven representative vessels.

## 6. Fisher Island, X44, west river and grade breaks

The [Fisher Island inspection](https://www.fisherislandfica.com/wp-content/uploads/2023/08/2023-08-26-FICA-Seawall-Assessment_Inspection-Report-_R2_S.pdf#page=119) gives +6.0 ft NAVD88 (+1.8288 m) as the cap elevation being used for Resident Marina bulkhead reconstruction. This is a construction level. The completed cap's as-built crest and its variation around the basin remain open.

Two historical topobathymetric LiDAR flights sampled the X44 submerged approach. At 3 m seaward of the mapped shoreline anchor, the March 2017 and November 2018 medians are −0.304 and −0.298 m NAVD88. At 6 m they are −0.644 and −0.678 m, and the shallow shoulder at 11–12 m is about −1.12 to −1.14 m NAVD88. The existing ramp was later replaced. The current submerged ramp bed, toe and official slip count remain open. November 2025 imagery shows zero fixed finger slips at the ramp, and the published ramp permit adds zero slips. [X44 station data](water/x44-ramp-bed-stations-v4.csv), [Fisher and X44 status](water/fisher-and-x44-control-status-v4.csv), [Methods](method/fisher-x44-and-ramp-grades-v4.md).

The [bathymetry extension](water/bathymetry-west-10m-v4.tif) adds 1,320 m to the west at the original 10 m alignment. The survey-supported band has 811 cells, including 638 with September 17, 2026 Army Corps data. The other depth band stores 247 generalized model cells with source uncertainty. River Landing has survey support in 66 of 82 sampled frontage cells. Hurricane Cove has 14 of 146 and River Cove has 17 of 116, concentrated near the channel. The inner marina beds remain open. The 16 [Hurricane Cove historical contour values](water/hurricane-cove-historic-contour-controls-v4.csv) document the 2021 conditions at approximately −1.99 to −3.52 m NAVD88. Published −7 ft MLW dredging was a design target. The River Cove developer's approximate 4–8 ft range lacks a datum and spatial distribution. [Grid method](method/bathymetry-west-v4.md), [Footprints](water/bathymetry-west-marina-areas-v4.geojson), [Coverage table](water/bathymetry-west-coverage-v4.csv).

The [60-record grade-break audit](ground/ramp-grade-break-audit-v4.csv) includes [9,360 station-band rows](ground/ramp-grade-profile-stations-v4.csv). At the north end of South Miami Avenue span 2, structure 874664, a 2021 LiDAR grade change and a 2023 image-visible pavement seam support a short control 4.50 m landward of the inherited line. The pavement there is +9.089 m NAVD88, with grade going from +5.238% to +2.344% toward the deck. Working allowances are ±3.2 m longitudinal and ±0.15 m vertical. Six profiles remain broad or variable, 50 lack a robust hinge and three were withheld for sparse or contaminated support. [New grade line](ground/ramp-grade-breaks-additions-v4.geojson).

## 7. Virginia Key MHW

Use **+0.047 m NAVD88** for NOAA Virginia Key, station 8723214, on the 1983–2001 tidal epoch. The metric station values give 3.750 m MHW minus 3.703 m NAVD88 on the same station datum. A cell-by-cell recomputation matches the inherited 1,377 flagged water cells. The value also matches the three inherited Virginia Key bridge rows and the 26 new Rickenbacker West span calculations. The +0.061 m entries belong to the separate Venetian permit, which uses +0.20 ft from its Miamarina project reference. [Virginia Key datum method](method/virginia-key-mhw-v4.md), [Datum crosswalk](water/virginia-key-datum-uses-v4.csv), [NOAA station](https://tidesandcurrents.noaa.gov/datums.html?id=8723214).

## Validation and branch checkpoints

Validated CSV column counts, GeoJSON feature IDs and geometry, join keys into the inherited records, the west raster alignment and evidence-band masks, and the Virginia Key threshold. OSM-derived references retain source IDs and attribution. Research additions are confined to this handoff directory.

| Checkpoint | Commit |
| --- | --- |
| Brickell Key permit and cap controls | `26b27fe6` |
| Seawall crest audit | `329232b0` |
| Seawall widths, materials and railings | `55e29205` |
| Bridge elevations and clearance evidence | `e057b554` |
| Tunnel portal geometry | `9e6f2f8b` |
| Historical PortMiami cap strips | `28f2577d` |
| December PortMiami construction and cargo | `8b48e563` |
| Westward Miami River bathymetry | `6ab28864` |
| Fisher Island, X44 and ramps | `6d574036` |
