# PortMiami waterfront and Terminal G

Checked December 11, 2026. Apply the nine records in [features-additions-v3.geojson](features-additions-v3.geojson) to the 4c features by their `replaces` identifiers. Coordinates inherit the 4c EPSG:26917 local frame. Absolute heights use NAVD88 metres unless stated otherwise.

## Terminal G (#1347)

The replacement terminal is **under construction**. The county held the groundbreaking on January 8, 2026. NV2A reported terminal steel erection underway in late April, with foundation work starting for the separate 2,200-space garage after demolition of the former Port Administration Building. A July 19 account from an on-site visitor independently describes the terminal steel already in place. The displayed posting dates for the two accounts were recovered from their LinkedIn activity timestamps and denote publication, while the July writer says the visit occurred that week. [County groundbreaking](https://www.miamidade.gov/global/release.page?Mduid_release=rel1767820200449972), [NV2A construction update](https://www.linkedin.com/posts/nv2a_portmiami-constructionprogress-cruiseterminalg-activity-7454985691849113600-jE32), [MasTec construction update](https://www.linkedin.com/posts/mastec-clean-energy-infrastructure-group_masteccei-nv2a-portmiami-activity-7455964325690900480-skgf), [July site account](https://www.linkedin.com/posts/maria-fernanda-izarra-torcat_from-reviewing-shop-drawings-on-a-screen-activity-7484600859981615104-Dc6W).

The county's later 2026 bond materials continue to describe the redevelopment and give October 2027 for delivery of two boarding bridges. The contractor targets December 1, 2027 for operations. The construction envelope in the feature comes from the November 17, 2025 USDA image; framing progress comes from the 2026 sources. The design calls for at least two passenger terminal levels, as shown by the ground-floor lobby and second-floor lounge in the cultural affairs brief, and a separate nine-level garage. [County bond statement, project summary](https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/261887.pdf#page=47), [boarding bridge program](https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/261887.pdf#page=61), [award exhibit](https://www.miamidade.gov/govaction/legistarfiles/MinMatters/Y2025/251321min.pdf#page=5), [garage scope](https://documents.miamidade.gov/app/calls-to-artists/12-20-25-terminal-g-call-to-artists.pdf#page=5), [upper lounge](https://documents.miamidade.gov/app/calls-to-artists/12-20-25-terminal-g-call-to-artists.pdf#page=7), [ground-floor lobby](https://documents.miamidade.gov/app/calls-to-artists/12-20-25-terminal-g-call-to-artists.pdf#page=8).

The December installed floor count, active construction crane count, roof/on-site enclosure state and top-of-steel height remain open. Public sources reviewed for those fields included the county project and code-administration material, PortMiami's maps and capital program, the joint venture and its partners, construction visit posts, and dated public cruise views.

## Tunnel headwalls

| Portal | Architectural cap, m NAVD88 | Exterior approach sample, m NAVD88 | Cap above sample, m | Assigned working uncertainty, m |
| --- | ---: | ---: | ---: | ---: |
| Watson | 25.94 | -2.74 | 28.68 | ±0.90 |
| Dodge | 26.25 | -2.84 | 29.10 | ±0.60 |

The height reference is the **top of the visible architectural headwall above adjacent sloping pavement**, useful for the exterior silhouette. Class-6 roof returns match the headwall trace on the November 2025 orthophoto. Watson's cap p75 is 25.94–25.97 m as the sample grows from 1.5 to 4 m half-width; Dodge's stays at 26.25 m. Both include sloped or stepped surfaces. The roadway median is a local reference and varies across the two depressions. The independent posted vehicle-height limit is 15 ft (4.572 m). [NOAA 2021 cloud](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [USDA 2025 orthophoto](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117), [architect's exterior photographs](https://www.archdaily.com/540262/portmiami-tunnel-arquitectonicageo), [PortMiami vehicle guidance](https://www.miamidade.gov/portmiami/port-tunnel.page).

## Six cruise berth crests

| Berth | Crest working proxy, m NAVD88 | Basis and time |
| --- | ---: | --- |
| 4 | 1.84 ±0.35 | Median of 28,260 class-2 points on the 2021 north apron, 10–15 m inside the mapped edge |
| 5 | 1.81 ±0.40 | Median of 22,751 class-2 points in the same 2021 apron band |
| 6 | 1.82 ±0.45 | Median of 9,364 class-2 points in the same 2021 apron band |
| 8 | Open | Pre-project 2021 ground comparison at +2.21 m NAVD88 along the 4c alignment; current MSC cap unverified |
| 9 | Open | Pre-project 2021 ground comparison at +2.53 m NAVD88 along the 4c alignment; current MSC cap unverified |
| 10 | Open | Pre-project 2021 ground comparison at +2.87 m NAVD88; interim design, permitting and limited early works authorization |

All three numerical crest proxies use apron grades at a horizontal offset. A physical cap can stand above that surface. The wide, coherent apron band is the closest shared strip with good ground coverage for berths 4–6, and these legacy grades are usable for terrain fitting at the stated uncertainty. The separate North Bulkhead realignment is planned for berths 1–6. One March 2026 interim cross-section at Terminal G illustrates a +9.00 ft NGVD29 cap in design; the November bond description gives a uniform 10 ft cap as a north bulkhead redevelopment goal and leaves its datum unstated on that page. The section and program goal have different scopes and are retained as context. [NOAA LiDAR metadata](https://www.fisheries.noaa.gov/inport/item/76028), [interim design sheet](https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/260760.pdf#page=83), [December realignment agreement](https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/262112.pdf#page=10), [bond statement, resiliency](https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/261887.pdf#page=60).

MSC built a new bulkhead for berths 8–9 after the April 2021 cloud survey. October 2026 action covers Berth 10 design, permitting and limited early works, with a future tie to Berth 9; the current and future cap elevations for the three locations remain unresolved. The three pre-construction surface samples are stored as `original_ground_m_navd88`. [MSC waterside scope](https://www.miamidade.gov/govaction/legistarfiles/MinMatters/Y2021/210205min.pdf#page=140), [Berth 10 interim action](https://documents.miamidade.gov/opba/2026/2026-10-20-bcc-agenda-notes.pdf#page=29).

## Gantry crane identifiers

The [fleet register](crane-fleet-v3.csv) records all 13 operator IDs C4–C16, four manufacturer families, working dimensions and the operator's publicly reported wharf checked on December 11. The [image crosswalk](crane-serial-crosswalk-v3.csv) lists area candidates for each of the 13 November 2025 observations. No source gives a readable ID matched to one dated 2025 rail position, so both exact observation joins and factory serials remain open. Crane 9 moved from Wharf II to Wharf V in September–October 2025. The tariff's grouped wharf allocations and the operator's later assignments differ, which matters for otherwise plausible west-to-east matching. The operator lists C4 and C10 as out of service and scheduled for decommission in a September 2026–June 2027 program; they stay in the dated inventory. [Operator status](https://cranemgt.com/), [operator fleet specifications](https://cranemgt.com/cranes), [relocation and disposal records](https://cranemgt.com/projects), [county tariff](https://documents.miamidade.gov/ao-io/IO/IO-04-04.pdf#page=45).

Reproduce the geometric extraction and regenerate the CSV and GeoJSON outputs using the [method and source audit](../../method/port-waterfront.md).
