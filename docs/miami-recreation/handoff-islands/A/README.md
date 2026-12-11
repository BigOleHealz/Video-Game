# A. Shoreline elevations and surveyed beach transects

Delta observations against Video-Game `main` at `7cbc5c03`. Reach IDs refer to `assets/miami/water/seawalls.json` unless they begin with `terminal-`, `monument-`, `virginia-`, or `hobie-`. The sample geometry uses packet-local metres, with x east and z south. Vertical values use metres NAVD88.

[Shore crest strips](shore-crest-strips-delta.csv) carry 92 measured 2021 hard-edge strips, 27 measured upper-surface proxies, the rederived Miami River south-bank pilot and 651 unmeasured rows. A measured strip applies only to its `local_trace_xz_m` and bounded station interval. Treat `p05_m` and `p95_m` on unmeasured rows as diagnostic statistics from a rejected candidate. The old estimated height, where populated, remains in `baseline_crest_m`.

| Area | Reviewed targets | Measured hard strips | Measured part of previously open baseline | Measured part of estimated baseline | Other observations |
| --- | ---: | ---: | ---: | ---: | --- |
| Venetian Islands | 304 | 37 | 381.5 m | — | 267 unmeasured |
| South Beach bay side | 107 | 5 | 57.1 m | — | 102 unmeasured |
| Brickell Key | 50 | 1 | 7.9 m | — | 49 unmeasured. The 1.046 m crest is on the separate south hotel frontage. |
| Miami River north bank | 40 | 6 | 59.4 m | — | 34 unmeasured |
| Miami River south bank | 30 | 4 | 44.3 m | — | 26 unmeasured, plus the separately rederived 2 m control |
| Brickell Bay Drive | 78 | 16 | 200.8 m | — | 62 unmeasured. The City publishes a project-area crest of 1.280 ± 0.031 m. |
| Star Island | 23 | 4 | — | 64.0 m | 19 unmeasured |
| Palm Island | 25 | 0 | — | — | 25 unmeasured, including the sole 19.9 m mapped hard reach with no crest |
| Hibiscus Island | 33 | 2 | — | 11.9 m | 31 unmeasured |
| Terminal Island | 50 | 17 | — | — | 207.7 m of 2021 hard-edge strip support across 17 of 50 shoreline windows. Most accepted values are near 1.75 m. |
| Fisher Island rock margins | 22 | — | — | — | 19 surface proxies in 380.0 of 440.0 m of mapped rock reaches. Three profiles lacked adequate classified-ground stations. |
| Virginia Key causeway fill | 4 | — | — | — | Four embankment-margin proxies |
| Hobie Beach | 2 | — | — | — | Two upper-beach proxies |
| Monument Island | 2 | — | — | — | Two rock-margin proxies. A continuous engineered wall crest remains unmeasured. |

The six screened areas with numeric support on formerly open hard walls contribute about **751 m** of sampled strips. Palm's missing reach and the existing Fisher and Watson hard-wall gaps contribute no new hard-wall strip support. The baseline `coverage` field reports 10,914.5 m of open hard walls throughout its study area. The baseline records 49% of Star, 61% of Palm and 64% of Hibiscus charted hard-wall length without a measured crest when estimated and blank reaches are grouped. Wider shoreline inventory denominators may include reaches omitted from that asset. These counts cover the charted hard-wall register.

[Published crest checks](published-controls-delta.csv) include one value and four `not published` results. The USACE Brickell Key permit gives the proposed cap and existing adjacent grades. The existing-cap callout has no elevation. The earlier permit-aligned LiDAR controls remain available in handoff 6c. An additional local crest in this delta is on the south hotel frontage and applies only within the sampled 2021 interval. Construction since the collection date can supersede historic wall geometry, particularly in the Brickell Key hotel and José Martí Park project areas.

The south-bank pilot replay found **1.081 m NAVD88** from 20 class-2 points, with 1.000–1.102 m P05–P95 and an original working bracket of 0.9–1.2 m. This rederives the existing handoff-2 point-window observation as a numerical table row. Its geometry covers 2 m of accessible quay-top surface.

[FDEP profile stations](fdep-profile-stations-delta.csv) recover **1,369 observations across seven additional dated survey lines**. South Beach R-72, R-73 and R-74 and Fisher R-75, R-77 and R-78 date to September 1, 2020. Fisher R-76 uses its latest matching archival survey, August 8, 2007. The September 2020 file omits R-76, and October 2025 files checked do not include any of these seven lines. The prior South Beach R-66 to R-71 comparison was retained in the previous handoff. The exported points record measured transects, including offshore portions with more limited FDEP QA. The largest observed beach/upland values range from 3.901 to 5.273 m NAVD88 at those three South Beach lines and from 1.951 to 2.256 m at the four Fisher lines. These maxima are visual reference values pending dune-feature classification.

[Source verification](source-verification.csv) gives retrieval date, licence, and HTTP status. The shell sandbox local DNS initially blocked public sources. Approved HTTPS requests verified the NOAA datasets, FDEP files, key USACE drawing and City sources. The status log retains three initially reviewed alternatives that the independent shell HTTP check returned as 403. Their contents are excluded from the measurement tables. The public City project page, FDEP plan and direct USACE public-library endpoint were accessible alternatives. No raw orthophoto or permit artwork is included.

[Reproduction](method/README.md) covers the raw downloads, packet frame, criteria, visual review, and survey parser.
