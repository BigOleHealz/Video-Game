# Miami water, ground and port research

Checked December 11, 2026 for [waterfront and crossings #1343](https://github.com/BigOleHealz/Video-Game/issues/1343), [bathymetry #1344](https://github.com/BigOleHealz/Video-Game/issues/1344) and [PortMiami #1347](https://github.com/BigOleHealz/Video-Game/issues/1347). The handoff contains a continuous 10 m bathymetry grid across CUSP-masked water, 51 South Beach profiles, 146 qualified seawall-cap controls and 56 dated PortMiami features. The main gaps are continuous surveyed wall crests, built grade breaks, fixed-span bridge clearances and late-2026 PortMiami imagery. Where revisions exist, use the latest file in the table.

## Files

Counts use each record's principal basis. Mixed records carry separate fields for geometry, elevation and published dimensions. Blank fields are unresolved.

| Current file | Records and basis |
| --- | --- |
| [Bathymetry grid](water/bathymetry-10m.tif) | 657,360 cells. 339,428 aggregated BlueTopo cells, 5,552 CUDEM cells and 312,380 NoData land cells. |
| [Bathymetry sources](water/bathymetry-sources.csv) | 7 published raster, metadata or shoreline inputs with SHA-256 hashes. |
| [Holdout soundings](water/soundings-holdout-additions.csv) | 2,353 published NOAA ENC depths and 128 measured USACE river soundings. |
| [Channels v2](water/channels-additions-v2.geojson) | 86 features. 43 USACE reach polygons, 39 USACE centreline segments and 4 estimated southern ICW midlines. |
| [Marinas v3](water/marinas-additions-v3.csv) | 16 rows, 9 published and 7 estimated by principal basis. 11 estimated bed controls, 7 published counts and 6 published length limits. |
| [Seawall crests v2](water/seawall-crests-additions-v2.geojson) | 1,300 line segments. 146 measured and 477 estimated crests, with 677 charted segments left open. |
| [Grade breaks](ground/grade-breaks-additions.geojson) | 68 estimated transition lines, including 60 ramp-end controls and 8 steps, walls or terraces. 65 have bracketing elevations. |
| [Beach lines v2](ground/beach-lines-additions-v2.geojson) | 4 estimated feature lines with 51 vertices each. Vertex elevations come from the NOAA DEM where available. |
| [Beach profiles v2](ground/beach-profiles-additions-v2.csv) | 5,921 measured DEM elevations at 51 transects. Surface labels and station-zero positions are estimated. |
| [FDEP profile checks](ground/fdep-profile-checks.csv) | 379 measured 2020 elevations across 11 survey lines. |
| [Bridge clearances v2](crossings/bridge-clearances-additions-v2.csv) | 22 published inventory rows with 10 vertical clearances and 10 span or channel widths. |
| [Crossing lanes](crossings/lanes-additions.csv) | 8 published configurations, with separate MacArthur spans and Rickenbacker sections. |
| [Port features](islands/dodge-island-portmiami/features-additions.geojson) | 56 features, 11 published and 45 estimated geometries. The height fields include 10 measured, 2 published and 17 estimated dimensions. |
| [Port observation register](islands/dodge-island-portmiami/notes-additions.md) | 56 dated feature entries and a record of changes and gaps. |
| [Typical ship classes](islands/dodge-island-portmiami/typical-ships.csv) | 10 published size examples with berth context. |
| [This report](REPORT.md) | Methods, checks, sources and gaps. |

| Earlier file | Records and basis |
| --- | --- |
| [Channels](water/channels-additions.geojson) | 82 published geometries, before the 4 estimated ICW midlines. |
| [Marinas](water/marinas-additions.csv) | 16 rows, 9 published and 7 estimated. 8 provisional bed controls. |
| [Marinas v2](water/marinas-additions-v2.csv) | 16 rows, 9 published and 7 estimated. 10 bed controls. |
| [Seawall crests](water/seawall-crests-additions.geojson) | 1,300 segments. 127 measured, 496 estimated and 677 crest gaps. |
| [Beach lines](ground/beach-lines-additions.geojson) | 6 estimated features before four additional DEM tiles were available. |
| [Beach profiles](ground/beach-profiles-additions.csv) | 5,921 rows, with 4,263 measured elevations and 1,658 blank elevations. |
| [Bridge clearances](crossings/bridge-clearances-additions.csv) | 22 published inventory rows before the additional Coast Guard evidence. |

## Bathymetry

The grid is 996 × 660 cells with one float32 NAVD88 elevation band, EPSG:26917 and NoData −9999. Its northwest edge is E 578442.3982486561, N 2853715.7623790684. Local bounds are x −8600 to 1360 and z −2700 to 3900. Valid source footprints are area-averaged onto the target lattice. The land mask tests target cell centres against the original projected CUSP polygons. Every one of the 344,980 water-marked centres has a raster value. Virginia Key offsets are MLLW −0.614 m, MSL −0.272 m and MHW +0.047 m relative to NAVD88. [CUSP archive](https://geodesy.noaa.gov/dist_shoreline/SC_GA_E_FL_Inclusive_20261022.zip), [Virginia Key station 8723214](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/8723214/datums.json?units=metric).

| Area | Primary source and date |
| --- | --- |
| Bay flats and Atlantic approach | October 2026 BlueTopo 4 m tiles. The largest footprint is 2018–2019 NOAA NGS topobathy. Some historical contributors date to 1934–1935. |
| Government Cut, Fisherman's Channel and port basins | BlueTopo includes USACE 26-230 from September 13–16, 2026, along with older surveys in parts of the harbor. |
| Miami River | BlueTopo includes USACE 26-253 from September 17, 2026 along with 2023 and older fragments. |
| ICW | BlueTopo includes 2022 east-coast ICW and 2018 Miami-to-Crossbank USACE surveys. |
| Gaps | Two 2018-release NOAA CUDEM tiles fill 5,552 cells. Their individual survey vintages remain unresolved. |

BlueTopo and CUDEM are already in NAVD88. In BlueTopo overlap the lower reported uncertainty wins. The extraction accepted CC0 contributors and excluded county, ENC-coded and generalization contributors. Selected BlueTopo uncertainties have a median of 1.06 m and P90 of 1.318 m. The CUSP mask and terrain surveys have different dates. The 1,377 water-marked cells above MHW, including 294 above +1 m NAVD88, can contain nearshore topography or structural returns. They retain their source values. Marina edges and shallow boat routes that intersect these cells need local checks. [BlueTopo specifications](https://nauticalcharts.noaa.gov/data/bluetopo_specs.html), [CUDEM catalog and tiles](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/NCEI_ninth_Topobathy_2014_8483/FL/index.html), [USACE eHydro](https://www.sam.usace.army.mil/Missions/Spatial-Data-Branch/eHYDRO/).

### Holdout results

The holdout uses one handoff-3 ENC sounding per 10 m cell inside the box, preferring local-scale cells, and one 2012 USACE point per 50 m bin within the Miami River channel. These observations were reserved from direct grid input. The composite source metadata cannot prove survey-level independence for every historical chart sounding. Nine soundings hit masked cells. River error includes 14 years of potential shoaling and maintenance and uncertainty from the regional datum conversion. [NOAA ENC catalog](https://www.charts.noaa.gov/ENCs/ENCs.shtml), [USACE 2012-193](https://ehydroprod.blob.core.usgovcloudapi.net/ehydro-surveys/CESAJ/MI_01_MIA_20120827_CS_2012_193_1.ZIP).

| Group | Sampled / records | Median absolute error (m) | P90 (m) | Max (m) |
| --- | ---: | ---: | ---: | ---: |
| All holdouts, containing cell | 2,472 / 2,481 | 0.253 | 0.504 | 4.464 |
| ENC only | 2,351 / 2,353 | 0.252 | 0.469 | 4.464 |
| Biscayne Bay and harbor approaches | 2,151 / 2,152 | 0.251 | 0.470 | 3.874 |
| Government Cut | 26 / 26 | 0.347 | 1.303 | 4.464 |
| ICW vicinity | 171 / 172 | 0.250 | 0.381 | 2.395 |
| Miami River, ENC | 3 / 3 | 0.365 | 1.223 | 1.438 |
| Miami River, 2012 USACE | 121 / 128 | 0.274 | 1.179 | 3.344 |

Containing-cell lookup puts **89.9%** within 0.50 m. For 2,436 observations with a complete four-cell neighborhood, bilinear lookup gives 0.254 m median, 0.491 m P90 and 3.380 m maximum, with 90.2% within 0.50 m. The [#1344](https://github.com/BigOleHealz/Video-Game/issues/1344) maximum error target of 1 m remains unmet.

Channel polygons and official axes come from the USACE National Channel Framework. Four southern ICW midlines use transverse midpoints of the official polygons. The controlling field is the least depth reported in the channel middle half when that half had at least 85% survey coverage. The four southern ICW reaches retain open controlling depths. Among centreline samples spaced at 20 m, one of 567 harbor cells was shallower than its controlling depth with a 1 cm tolerance. The 209 river checks and 77 northern ICW checks met their represented controlling values. Project depths are USACE reach attributes. The river has a 15 ft authorized project depth, while the earlier ENC polygon's 2.4 m charted depth and the 2026 controlling values describe other quantities. [USACE National Channel Framework](https://services7.arcgis.com/n1YM8pTrFmm7L4hs/arcgis/rest/services/National_Channel_Framework/FeatureServer), [Coast Pilot 4, Chapter 10](https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp4/CPB4_C10_WEB.pdf), [Miami Harbor project dimensions](https://www.saj.usace.army.mil/About/Congressional-Fact-Sheets-2025/Miami-Harbor-FL-O-M/).

Miamarina's current City count is **125 wet slips**, with a **70.10 m** maximum vessel length and **−5.76 m NAVD88** local bed proxy. The bed controls are medians of small water-cell windows, and individual slips and entrances have their own depths. The former Sea Isle owner portfolio lists 152 wet slips while its property narrative still says 185. Brickell Key has no confirmed operating marina in these sources. Vice City is on the mainland. X44's exact ramp layout, bed and marine capacity remain open. Most basins lack verified individual slip inventories or vessel limits. River Landing is 323 m west of the grid. Hurricane Cove and River Cove are upstream references with positions missing here. Maule Lake is around local z −17 km, outside the grid. [City Miamarina](https://www.miami.gov/Parks-Public-Places/Marinas/Miamarina-at-Bayside), [Integra portfolio](https://www.integrafl.com/business-types/integra-marinas/), [River Landing](https://www.riverlandingmiami.com/marina/), [FAA chart supplement](https://aeronav.faa.gov/Upload_313-d/supplements/CS_SE_20261029.pdf#page=141), [Maule Lake boundary description](https://flrules.elaws.us/fac/68c-22.025).

## Seawalls and grade breaks

The crest value is the P50 of 2021 NOAA LAS classes 1 and 2 in a 2.0 m × 0.5 m strip placed from imagery and chart or CUSP evidence. The automated measured category requires a charted hard edge with strong imagery evidence, at least nine points and P95–P05 ≤ 0.16 m. Visual review confirmed 19 additional cap positions. Each direct measurement covers the narrow strip within a candidate segment of up to 20 m. The adjacent DEM grades are reserved for terrain and ramp evidence. [NOAA LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), [NOAA 2023 imagery](https://www.fisheries.noaa.gov/inport/item/71599), [USDA 2025 NAIP](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

| Area | Measured | Measured segment length (m) | Estimated | Charted with crest open | Candidate CUSP reference (m) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Miami River north | 11 | 205 | 67 | 39 | 6,789 |
| Miami River south | 3 | 56 | 27 | 30 | 2,138 |
| Brickell Bay Drive | 27 | 513 | 8 | 72 | 1,163 |
| Brickell Key | 1 | 20 | 1 | 90 | 1,824 |
| Bayfront | 1 | 20 | 4 | 0 | 919 |
| South Beach bay shore | 21 | 398 | 20 | 121 | 3,300 |
| South Pointe | 4 | 77 | 28 | 0 | 1,612 |
| Venetian | 65 | 1,274 | 113 | 325 | 10,104 |
| Star | 4 | 80 | 36 | 0 | 1,979 |
| Palm | 2 | 40 | 37 | 0 | 2,864 |
| Hibiscus | 4 | 80 | 24 | 0 | 2,471 |
| Fisher | 1 | 20 | 94 | 0 | 7,720 |
| Watson | 2 | 40 | 18 | 0 | 2,604 |

CUSP reference lengths include shoreline without walls. Chart and CUSP alignments can differ. Every estimated crest has an edge ID and method, and v2 preserves earlier feature IDs at subsegment scope. Continuous coverage, precise 0.15 m break locations, cap widths, railings and face materials remain open. Handoff-2's 1.081 m south-bank sample stays a separate point control.

The grade breaks are candidate lines. Ramp geometry draws on the existing approach and deck axes, with elevations bracketing the approach terrain and deck. Park, quay, podium and path transitions use 4 m terrain on either side of interpreted lines. The true station and riser height of a specific break require as-built or field evidence.

## South Beach

The 51 profiles have a maximum spacing of 45 m in local z, with a station every 2 m eastward to the interpreted 2023 waterline. Station zero west of the beach uses the mapped Ocean Drive centreline plus 5.5 m. Beachwalk provides the northern start proxy beyond Ocean Drive's terminus near 15th Street. The terrain uses 2021 NOAA LiDAR-derived 2 ft bare-earth DEM cells converted from US survey feet. Surface classifications and wet/dry positions use October 21, 2023 RGBN imagery and CUSP context. Four additional tiles closed the profile elevation gaps in v2. [NOAA 2021 DEM](https://www.fisheries.noaa.gov/inport/item/76039), [NOAA imagery](https://www.fisheries.noaa.gov/inport/item/71599).

The generalized dune crest and toe are topographic picks and the vegetation and dry-sand limits are image proxies. Crossing paths, shade, grooming, tide and later fill can shift local features. FDEP's September 2020 survey at R-66 through R-71, including half ranges, yields a 0.055 m median difference and 0.237 m P90 across 379 paired 2020–2021 elevations. The October 2025 file in the archive did not cover these monuments. Continuous post-2023 dune and wet/dry lines remain unverified. [FDEP survey archive and format](https://floridadep.gov/rcp/beach-survey-services/content/historic-shoreline-database).

## Bridges and lanes

- **MacArthur.** The west pair, FHWA 870771 and 870772, has **four lanes each way** after the 2013 widening. At the mainland westbound join, three continue through and the fourth serves the exit. The east bridge, 870077, has **three each way**. Main clearances are 19.812 m MHW west and 10.668 m east. [Engineering report](https://www.miamidade.gov/resources/transportation_publicworks/documents/beach-corridor-rtp-report.pdf#page=26), [FHWA 2026 Florida NBI](https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson), [Coast Pilot 4](https://www.nauticalcharts.noaa.gov/publications/coast-pilot/files/cp4/CPB4_C12_WEB.pdf).
- **Venetian.** All 12 bridge IDs are present. The west draw has 3.658 m closed clearance and 27.432 m between fenders. The latest east filing gives 1.853 m closed and 21.946 m across. Earlier NOAA and Coast Guard records describe different east values. The ten fixed spans lack verified clearances. The existing roadway carries one lane each way. [West draw rule](https://www.govinfo.gov/content/pkg/FR-2018-04-17/pdf/2018-08011.pdf#page=2), [2026 Coast Guard east draw notice](https://navcen.uscg.gov/sites/default/files/pdf/bridges/publicNotices/D07_PN02-26_Venetian_Biscayne_miami_FL.pdf#page=1), [2026 bridge replacement presentation](https://www.miamidade.gov/resources/transportation_publicworks/documents/venetian-cswy-project-public-presentation.pdf#page=14).
- **Other marine bridges.** The file gives clearances for Brickell Avenue, South Miami Avenue, Brickell Key Drive, Port Boulevard, William Powell and Bear Cut. South Miami Avenue is 21 ft in Coast Pilot and 19 ft in FHWA. The Rickenbacker West clearance and Brickell Key Drive NBI ID remain open. Widths carry channel, span or fender context. Side span clearances and published absolute NAVD88 soffits remain open. Drawbridge schedules use standing provisions in 33 CFR Part 117. [Coast Pilot 4](https://www.nauticalcharts.noaa.gov/publications/coast-pilot/files/cp4/CPB4_C12_WEB.pdf), [FHWA NBI](https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson), [33 CFR Part 117](https://www.govinfo.gov/content/pkg/CFR-2025-title33-vol1/xhtml/CFR-2025-title33-vol1-part117.html).
- **I-395.** The December 9, 2026 report documents starter elements for the two remaining arches, westbound deck pours and removal of the old ramp after the westbound I-395 to southbound I-95 replacement opened. The planned mainline has three through lanes each way and separate connectors. The broader project is forecast for late 2029. Marine clearances apply at MacArthur. The signature span crosses city streets. [December 9 update](https://i395-miami.com/weekly-alerts/weekly-project-update-i-395-s-r-836-i-95-design-build-project-december-9-2026/), [FDOT project factsheet](https://www.fdotmiamidade.com/project-files/167/Factsheet-i395-English_2025.pdf).

## PortMiami

The [feature dates and changes](islands/dodge-island-portmiami/notes-additions.md) cover all 56 records. Terminal AA opened April 5, 2025 and appears in the November 17, 2025 imagery with its separate garage. The builder gives 29 m for the terminal and 31 m for the garage. Terminal G was an open work site in the same image, broke ground January 8, 2026 and was still reported under construction in May 2026. PortMiami forecasts completion in late 2027. The late-2026 steel or floor count, tower cranes, enclosure and structural outline remain unverified. [Terminal AA builder](https://www.fincantieri.com/en/newsroom/press-releases/2025/msc-cruises-inaugurates-new-terminal-in-miami-built-by-fincantieri-it-is-the-largest-and-most-technologically-advanced-in-the-world), [Terminal G groundbreaking and forecast](https://www.miamidade.gov/global/release.page?Mduid_release=rel1767820200449972).

Thirteen berth lines have estimated apron crest controls. Six have blank crests, including planned Berth 10. Exact berth limits, updated quay tops, surveyed cargo block count, crane serial matches and exact boom heights, portal headwall heights and Garage B remain open. The dates register records Terminal J's March 2026 seawall work, March tunnel mapping edits, June e-RTG completion and October documentation for the Berth 10 extension. The typical-ship rows give class sizes with unresolved funnel palettes and air drafts.

## Calls made without asking

- Used NOAA BlueTopo as the primary raster, NOAA CUDEM for gaps, and the date-specific USACE channel surveys through BlueTopo. Used ENC and older river soundings as the validation set. The source register includes checksums.
- Used Virginia Key's offsets for chart elevation conversion. Retained published MHW clearances and the surveyed MLLW channel depths. Absolute elevations use NAVD88 and physical dimensions retain their stated references.
- Placed candidate edges from dated imagery and preserved uncertainty where a sample did not cover the full feature. Used Beachwalk where the requested Ocean Drive kerb does not exist. Used operators' published marina counts and terminal-builder dimensions.
- Preserved earlier artifacts and published complete numbered revisions. Restricted the work to the brief's data and documentation scope.

## Source credits and reuse

| Source family | Credit and reuse |
| --- | --- |
| NOAA shoreline, topobathy and tides | US federal public domain. Credit NOAA NGS CUSP, NOAA NCEI CUDEM and NOAA CO-OPS Virginia Key station 8723214. |
| NOAA BlueTopo | CC0 1.0 selected contributions. Credit NOAA Office of Coast Survey BlueTopo / National Bathymetric Source, including the USACE Jacksonville District and NOAA NGS surveys. |
| NOAA 2021 LiDAR and 2023 aerial imagery | Federal public-domain/CC0 source catalogs. Credit NOAA Office for Coastal Management and project contributors. |
| NOAA ENC and Coast Pilot | US federal public domain. Credit NOAA Office of Coast Survey, NOAA ENC and U.S. Coast Pilot 4. |
| USACE eHydro and NCF | US federal public-domain data. Credit US Army Corps of Engineers Jacksonville District, eHydro and National Channel Framework. |
| FHWA, USCG and CFR | Federal public-domain records. Credit FHWA National Bridge Inventory, U.S. Coast Guard Southeast District and Office of the Federal Register. |
| FDOT | Published project facts. Credit Florida Department of Transportation District Six. |
| Florida DEP profiles | State public records. Credit Florida Department of Environmental Protection, Beach Survey Services and the survey consultant identified in each source file. |
| USDA NAIP | US federal public-domain imagery. Credit USDA Farm Production and Business Center, NAIP. |
| OpenStreetMap | ODbL 1.0. Credit [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Node and way IDs are retained on source links. |
| PortMiami, local government, builders and operators | Published values only. Credit Miami-Dade County Seaport Department / PortMiami, City of Miami and the named operator or builder. |

Validation covered file sizes below 25 MB, CSV headers and row widths, GeoJSON IDs and valid geometry, exact grid alignment, the float32 NAVD88 band, the CUSP NoData mask and the holdout joins.
