**Delta delivery.** The v5 research tables and geometry contain new observations or new review dispositions. The coverage CSV contains recomputed totals against 6c.

# Miami waterfront research handoff 7c

December 11, 2026. This handoff begins at 6c commit `5e11da5d`. Geometry uses metres east and south in the inherited EPSG:26917 frame, from easting 587042.3982486561 and northing 2851015.7623790684. Elevation fields name their datum and unit. The [source URL log](method/source-url-log-v5.csv) records HTTP results, source dates, rights and the evidence inspected. The imagery links are reference-only.

## 1. Original 6c replay

The [replay README](method/README.md) and original numerical programs are committed in `d41ea6b3`. They recover the crest audit, crest coverage, crest geometry, cap widths, tunnel headwall and surface controls, and berth observations and status. A run with the original 2021 NOAA LiDAR and dated orthophotos reproduced all eight 6c outputs byte-for-byte. The crest replay retains the original visual decisions in a [review control table](method/crest-review-controls-v4.csv).

## 2. Seawall crests

The [second-pass table](water/seawall-crest-steps-delta-v5.csv) reviews all 600 reaches that lacked a coherent image-aligned strip, led by Brickell Key, South Beach Bay and the Venetian islands. The [class-2/6 method](method/crest-step-method-v5.md) screened 39 numerical candidates. Fourteen 2021 crest intervals passed the frontage review. The accepted tops use class-2 returns and have a working vertical allowance of ±0.35 m. They cover 200.446 m of sampled intervals, including 170.671 m on previously open wall. The audit marks 585 reaches unmeasured and notes one rock-toe reclassification.

| Area | Hard-wall length | Length with a crest | Length at ±0.20 m or better |
| --- | ---: | ---: | ---: |
| Brickell Key | 1,030.55 m | 39.64 m (3.85%) | 19.82 m (1.92%) |
| South Beach Bay | 2,814.98 m | 977.14 m (34.71%) | 627.85 m (22.30%) |
| Venetian islands | 9,581.76 m | 4,020.08 m (41.96%) | 2,082.25 m (21.73%) |
| All reviewed shores | 23,189.24 m | 12,445.49 m (53.67%) | 6,950.35 m (29.97%) |

The [coverage delta](water/seawall-crest-coverage-delta-v5.csv) uses the inherited reach-length metric. Coverage rose from 52.97% to 53.67%. About 10.74 km remains open, and the 80% target remains unmet. The ±0.20 m numerator stayed at 6,950.352 m. The removal of 19.452 m of rock toe increased the percentage at that allowance. Brickell Key yielded no accepted step. The 211 imagery-unconfirmed candidates outside the two review cohorts remain open.

## 3. Low reaches

The [low-reach delta](water/seawall-low-reaches-delta-v5.csv) revisits all 23 unresolved values below 0.60 m NAVD88. The 2023 and 2025 images place `5c-south-pointe-097-016` on rock and vegetation seaward of the paved edge. That mapped alignment is non-wall. The other 22 remain unmeasured, including after a sensitivity run with the crest-height screen removed. Join both seawall audits on `baseline_edge_id` and apply `ingest_effect`. The low table carries the single withdrawal, and accepted step heights apply only between their stated parent stations.

## 4. Terminal G

Installed floor count, exterior enclosure and top elevation remain unresolved. The county's awarded scope describes a multistory terminal and a separate nine-level garage. The September 2026 county memo documents interior art planning. The October 27 operator filing still treats substantial completion as a future milestone. The [progress register](islands/dodge-island-portmiami/terminal-g-progress-delta-v5.csv) gives the dated sources and their scope.

## 5. Berth caps

The signed February 2025 as-built set gives **+10.00 ft high cap and +9.50 ft low cap** on both Berths 8 and 9. The [berth table](islands/dodge-island-portmiami/berth-cap-evidence-delta-v5.csv) links each berth to its sheets and gives both native values. The vertical datum for the as-built cap callouts remains unresolved, so the NAVD88 fields are blank. [Signed as-built drawing set, PDF pp. 10–13](https://portal.laserfiche.com/Portal/DocView.aspx?id=17700483&repo=r-dbdcc2bc).

The current construction or as-built cap at Berth 10 remains open. For Berths 4–6, the July 2021 permit set shows replacement and demolition scope. The existing cap elevations remain open. The 6c controls still describe the historical LiDAR observations.

## 6. Cranes and vessels

All ten remaining [crane coordinate joins](islands/dodge-island-portmiami/crane-coordinate-joins-delta-v5.csv) remain unresolved. The relocation contractor dates C9's move from Wharf 2 to Wharf 5 to September–October 2025. Its gallery documents the move, and the November orthophoto leaves individual fixed positions ambiguous. The [observation review](islands/dodge-island-portmiami/crane-observation-review-delta-v5.csv) records two inherited aerial points with ambiguous frames.

The six [vessel air drafts](islands/dodge-island-portmiami/vessel-air-draft-delta-v5.csv) remain unresolved. The checked sources give hull dimensions, water draught or generic heights with an unstated reference level. The builder's 290.2 m delivered Carnival Conquest length differs from the 894 ft length in the pre-delivery row carrying the often-cited air draft.

## 7. I-395 Signature Bridge

**Not published yet.** The December 9 owner update reports ongoing work on two arches and the westbound deck. The [status delta](crossings/signature-bridge-status-delta-v5.csv) leaves finished structure IDs and the NAVD88 soffit blank.

## 8. Cargo-yard rows

The [cargo row delta](islands/dodge-island-portmiami/cargo-occupied-rows-delta-v5.geojson) adds eight visible occupied segments across five lanes on one east-yard pad. The November 17, 2025 NAIP roof-band traces total 927.54 m² with a ±4 m working horizontal allowance. The [digitizing method](method/cargo-occupied-rows-v5.md) regenerates those polygons from the reviewed controls. The remaining row geometry, current December 2026 limits and operator block count are unresolved.

## 9. Fisher Island, X44 and roadway grades

The [Fisher Island and X44 evidence table](water/fisher-x44-permit-evidence-delta-v5.csv) cites the March 2023 Fisher Resident Marina permit section calling for +6.0 ft NAVD88 at the proposed cap. The completed cap elevation remains unresolved. The March 2022 X44 application depicts eight proposed seaplane positions across three floating docks. FDEP directed withdrawal of that application in February 2023. The official current slip count remains unresolved.

The [roadway drawing review](ground/ramp-grade-drawing-status-delta-v5.csv) accounts for the 50 unresolved hinges across seven corridors. The reviewed drawings yielded zero qualifying grade-break controls tied to the inherited locations.
