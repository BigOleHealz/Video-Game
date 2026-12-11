# Miami recreation research handoff 5c

Reviewed December 11, 2026. Branch `codex/miami-specs-5c` starts from handoff 4c at `b0e8f71b`. The files below are additive research deliverables. Use the named versions alongside the [4c baseline](../handoff-4c/REPORT.md). Local coordinates use x east and z south from E 587042.3982486561 m, N 2851015.7623790684 m in EPSG:26917. Absolute elevations use metres NAVD88 unless the source uses a different stated datum.

## 1. Seawall crests

The [v3 register](water/seawall-crests-additions-v3.geojson) links all 1,300 inherited reaches to their replacements and adds seven natural shore reaches. Of 106 new direct crest measurements, 24 fill previously empty reaches covering 465.50 m and 82 upgrade proxy heights across 1,633.05 m. Ninety-three new readings carry a working vertical allowance of ±0.15 m and 13 carry ±0.20 m. LiDAR strips measure individual positions along a reach.

The Miami River south value changes from 4.468 to 1.143 m. The 3.173 m Watson value was traced to an inland surface and withdrawn. The park-side crest at that Watson reach remains open. The register identifies 13 cap widths and 64 face materials, and records guardrail evidence within Fisher inspection Section 4. The [Fisher inspection crosswalk](water/fisher-shoreline-inspection-evidence.csv) retains the published section facts. Four [Brickell Key inboard points](water/brickell-key-inboard-crest-controls.geojson) measure 1.006–1.229 m and locate a separate coping inside the mapped shoreline. [Seawall method and source manifests](method/seawall-method.md), [inboard method](method/brickell-key-inboard.md).

Crests remain open on 586 inherited hard-wall reaches covering **11.407 km**. Another 357 heights remain estimates. Major gaps include Brickell Key, the Venetian islands and South Beach Bay. Current as-built cap levels at Fisher's rebuilt resident marina and active Brickell Key construction remain unresolved. Guardrail endpoints and most widths and face materials also remain open.

## 2. Grade breaks

The [18 LiDAR-supported lines](ground/grade-breaks-additions-v3.geojson) include two Brickell Key terrace edges, five Bayfront Park controls, eight South Pointe Park tiers and three Lummus Park wall-top traces. Nine stair or seating-tier lines resolve the local break within ±0.15 m by the stated profile-fit test. Absolute horizontal accuracy follows the NOAA cloud's ±1.15 m specification at 95% confidence.

The [prior-control review](ground/grade-break-prior-review-v3.csv) records which of eight non-ramp hypotheses were superseded, withheld or retained as estimates. Sixty ramp starts and ends remain estimated. The southern Brickell Key redevelopment, Lummus 12th Street step hypothesis and full extents of the Serpentine Walkway wall remain unverified. [Revised grade-break method](method/grade-break-method-v3.md).

## 3. Bridge clearances and soffits

The [22-crossing register](crossings/bridge-clearances-additions-v3.csv) supplies 21 marine soffit elevations derived from clearance and local MHW. The [observations table](crossings/bridge-source-observations-v3.csv) records the datum, structure and passage scope. The I-395 Signature Bridge requirement is 25 ft (7.620 m) over roadways east of the FEC railroad and 19 ft west. The new bridge's as-built minimum, structure IDs and absolute soffit remain open.

All ten fixed Venetian span IDs have a 1.346 m above-MHW geometry control at the center of the middle span. Full-width minima remain open. The 2026 USCG east-draw values are 6.08 ft closed and 72 ft between fenders. The west draw uses 12 ft closed at the fenders, 16 ft at channel center, and a 90 ft fender opening. The current geometry uses the east notice's existing dimensions, with the proposed low-member geometry still open.

Use the South Miami Avenue charted 21 ft MHW clearance for its charted opening and the FHWA 19 ft value for conservative full-opening screening. The precise source reference planes and restriction points remain open. Brickell Key Drive is structure 876414 with 8 ft MHW clearance at a 49 ft charted opening. Rickenbacker West structures 874541 and 874542 have a 2.347 m drawing-derived representative clearance and 2.394 m derived soffit with ±0.40 m working uncertainty. The full-opening navigation dimension remains open. [Bridge method and source decisions](method/bridge-clearances-method.md).

## 4. PortMiami

Terminal G steel erection is confirmed in 2026. The published design has at least two terminal levels and a separate nine-level garage. December installed floor count, construction crane count, roof and enclosure condition, and actual top-of-steel height remain open. The Watson and Dodge tunnel headwalls measure approximately 28.68 and 29.10 m above their exterior approach controls, with cap elevations of 25.94 and 26.25 m NAVD88. A headwall reading covers the exterior architecture.

Berths 4, 5 and 6 have 2021 landward apron proxies of 1.84, 1.81 and 1.82 m NAVD88. Exact physical cap elevations for those three, current caps at berths 8 and 9, and the future berth 10 cap remain open. The operator fleet register identifies all 13 crane operating IDs. Individual matches to the dated aerial rail positions and OEM serial numbers remain unresolved. [PortMiami waterfront evidence and tables](islands/dodge-island-portmiami/port-waterfront-v3.md), [waterfront method](method/port-waterfront.md).

The November 2025 ortho shows 25 visually distinct container storage groups, with four ambiguous groups excluded. It predates the June 2026 yard phase II completion. The post-project operator block count remains unverified. The [ship register](islands/dodge-island-portmiami/typical-ships-v3.csv) adds funnel colors and estimated visible waterline-to-top heights of 64–81 m across seven representative vessels and ten terminal rows. Published vessel-specific air drafts and ballast or mast configurations remain open. [Storage group locations](islands/dodge-island-portmiami/cargo-yard-blocks-v3.geojson), [cargo and ship methods](method/port-cargo-and-ships.md).

## 5. Marinas

The [v4 register](water/marinas-additions-v4.csv) places the Brickell Key west baywalk reference at (−5485, +925) and records the association's docking prohibition. Hurricane Cove's published facility point is 879 m west of the bathymetry grid. The River Cove basin control is 1,110 m west, and River Landing is 323 m west. Their basin beds remain outside the grid. Maule Lake is excluded, with even its approximate southern reference 14.34 km north of the grid. [Location controls](water/marina-position-controls-v4.csv), [marina method](method/marina-positions.md).

The X44 ramp shore control is (−4567, −915), with a working horizontal allowance of ±6 m. The permit's designed toe is approximately −4.5 ft NGVD29. The closest direct-source approach bed sample is −3.26 m NAVD88 at 19.7 m offshore. The ramp-bed elevation, as-built toe and slip count remain open. [Approach measurements](water/x44-ramp-approach-v3.csv), [X44 evidence and method](method/x44-approach.md).

## 6. Beach profiles

The [51 revised profiles](ground/beach-profiles-additions-v3.csv) end at their October 2023 image contacts. The new endpoints move 36 transects seaward and six landward. Nine retain their previous endpoint positions. Shifts range from −1.25 to +2.50 m, with a median of +0.50 m. The dataset labels 103 wet-sand stations and leaves waterline elevations blank. Thirty-two inherited hydroflattened stations retain raw values alongside blank usable-ground fields.

The sb-40 and sb-41 peaks of 6.147 and 9.246 m cross the Il Villaggio podium. The raw readings are preserved and usable ground is withheld on 74 overbuilt or covered stations. The retained maxima on the dunes are 4.301 and 4.706 m. Ground beneath the podium and surveyed October 2023 waterline elevations remain open. [Shoreline and dune lines](ground/beach-lines-additions-v3.geojson), [shore controls](ground/beach-profile-controls-v3.csv), [peak audit](ground/beach-lidar-peak-audit-v3.csv), [beach method](method/beach-profiles.md).

The [kerb measurements](ground/ocean-drive-east-kerb-v3.csv) support the 5.5 m midblock estimate. Fifteen sections give median east offsets of 5.50 m in 2023 and 5.75 m in 2025. The curved sb-02 kerb lies 4.50–4.75 m east of the prior origin. The intersection, shadow and tree-covered sections lack qualified kerb picks. The profiles retain the inherited origin so the remeasured kerb can be applied using the sidecar. [Kerb method](method/ocean-drive-kerb.md).

## 7. Bathymetry disclosure

The 4c grid averages about **0.23 m deeper than the NOAA ENC soundings**. The exact ENC mean signed residual is −0.23513 m over 2,351 sampled soundings. The mean across ENC and historical USACE samples together is −0.22647 m over 2,472 sampled soundings. Residuals use the containing grid cell's NAVD88 elevation minus the reference elevation.

The [100 outliers](water/bathymetry-holdout-over-1m-v3.csv) have absolute residuals strictly greater than 1 m. They comprise 81 ENC and 19 historic USACE soundings. The [statistics](water/bathymetry-disclosure-summary-v3.json) identify nine other holdouts in masked cells. The original chart survey vintages, survey independence and causes of individual outliers remain unresolved. [Bathymetry method](method/bathymetry-disclosure.md).

The [MHW mask](water/bathymetry-water-above-mhw-v3.tif) flags 1,377 water cells strictly above +0.047 m NAVD88. The [+1 m NAVD88 mask](water/bathymetry-water-above-1m-navd88-v3.tif) flags 294 cells, all inside the first set. Both use the original EPSG:26917 10 m grid. A value of 1 marks an exceedance, 0 marks water at or below the threshold, and 255 carries the original NoData footprint. The grid retains its original elevations. [Virginia Key station 8723214](https://tidesandcurrents.noaa.gov/datums.html?id=8723214).

## Verification

The task sections link their inputs, assumptions, and executable research methods. The numeric deliverables reproduced from the cited inputs. The checks covered CSV row widths and identifiers, GeoJSON geometry and replacement links, the raster transform, threshold values and NoData footprint, and the 100 residual joins. The changes on this branch are additions inside this handoff folder. Published project dimensions are cited by value. Inherited OpenStreetMap identifiers and attribution remain in their source fields.

| Checkpoint | Commit |
| --- | --- |
| Seawall crests | `1e756e29` |
| Grade breaks | `6775f27e` |
| Bridge clearances | `4fb195b0` |
| PortMiami | `91e8ee8f` |
| Marinas | `897256cf` |
| Beach profiles | `b18902c2` |
| Bathymetry disclosure | `df2b2fef` |
