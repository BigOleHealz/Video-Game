# Miami civic landmarks · Handoff 5a

Research checked December 11, 2026. Branch `codex/miami-specs-5a` starts at handoff 4a commit `c296773bc3b4c7336751bfe0416de34c4236286c`. This pass adds source links, documented measurements and uncertainty for the eight follow-up groups.

## 1. Photo verification

All **52 distinct URLs** in the 71-row 4a register returned HTTP 200. For photographs, the check covered the source page, the image and the depicted subject and view. For NOAA rasters, the check covered the TIFF and the visible local site crop. The audit preserves the original rows and adds `verified_http`, `verified_date` and `verified_note`. The corrected register contains **59 unique photographs across 19 landmarks**. [Original-row audit](photos/landmark-photo-verification-v3.csv) · [Corrected photo register](photos/landmark-photos-additions-v3.csv)

## 2. Corrections

- The original 21 aerial rows refer to three NOAA imagery tiles. Each landmark now has a bounded crop reference with `kind=ortho-tile`. Current City Hall straddles two tiles. [Orthophoto references](photos/landmark-ortho-references-v3.csv)
- Stig Nygaard’s Mango’s row now has `med` confidence and descriptive notes. Both disputed 1111 Lincoln Road images show that garage’s exposed, sloping concrete structure and remain high-confidence details. [Corrected photo register](photos/landmark-photos-additions-v3.csv)
- The wide daylight frontage now represents New World Center. The shared park photograph remains with SoundScape. The close-up of duPont’s doors is labeled as a detail. [Corrected photo register](photos/landmark-photos-additions-v3.csv)

## 3. Missing photo views

Added Frost Science from the park approach, Police HQ’s angled frontage and dark-sky entry, two recognizable Arsht halls after dark or at dusk, and two ground-level views of Ferré Park. The prior distant Arsht blue-hour image remains useful for campus context. News Café has a post-reopening 2024 front, a 2012 corner and a 2007 night terrace. The city records 800 Ocean Drive as News Café, so the brief’s “Views Cafe” label refers to the same address in this handoff. [Photo register](photos/landmark-photos-additions-v3.csv) · [City café index](https://docmgmt.miamibeachfl.gov/WebLink/edoc/297225/LTC%20315-2024%20SIDEWALK%20CAFE%20INDEX.pdf?dbid=0&repo=CityClerk#page=7)

Open-licensed ground photographs of current Miami Beach City Hall at 1700 Convention Center Drive, as-built night views of Frost and PAMM, a perpendicular Police HQ side view and a full current News Café night façade remain unverified. The Frost dusk rendering is an early concept. The architect’s City Hall brochure shows the correct building, with reuse rights unconfirmed. [Frost rendering record](photos/photo-gap-rendering-references-v3.csv) · [City Hall architect portfolio](https://assets.ctfassets.net/7obzj0odnsj4/2jhcdTJruVJKKB3dpk1y2g/5ecbe997381a456ccb7efd27bcf42986/Miami_Beach_City_Hall.pdf#page=1)

## 4. Convention Center

The fin register locates the east and west runs in 4a’s local frame. The accepted design uses a **1.8288 m** center spacing and **30°** northward lean. One Fentress concept section scales to **0.99 m** projection, with a **0.89–1.09 m** drawing-read band. A2125 yields **4.1 ± 0.3 m** curtain-wall-to-canopy projection at one west door bay and about **1.9 ± 0.3 m** to a nearby fin edge. The east aerial transect measures **18–23 m** from the visible inner roof joint to the outer rim. East glass-to-tip depth, west maximum extent and individual as-built fin stations remain unverified. [Fin placement and section](facades/convention-center-fin-controls-v3.csv) · [West canopy plan controls](facades/convention-center-west-canopy-v3.csv)

## 5. Podium and floor intervals

The 21-row façade register has **10 podium or base controls** and **14 representative floor-to-floor values**, each scoped to its datum or building element. It includes Kaseya’s **5.9 m** west approach rise, PAMM’s **3.66 m** parking-to-veranda rise, the courthouse’s **14.7 m** outer base and **28.0 m** second setback, and Palace and Mango’s published **2.86 m** and **2.84 m** floor intervals. The 1111 Lincoln Road decks span roughly **2.6–7.5 m**. The Florida Building Commission confirms **three stories** at the News Café building. The façade table estimates **2.7 ± 0.6 m** between the upper hotel floors. Arsht and New World Center structural floor intervals remain unresolved. Site-only rows and buildings with no identifiable podium are marked in the register. The façade `photo_count` column carries the 4a snapshot. [Façade register](facades/landmark-facades-additions-v3.csv) · [News Café state building record](https://www.floridabuilding.org/fbc/commission/FBC_0209/Commission/FBC_Facilitatiors_Report_1208v2.pdf#page=42)

## 6. Historic courthouse height

Use **102.4 m above 4a grade** for the cupola apex, with a **±0.5 m** working allowance. The peak of the NOAA return cluster and the National Register’s **336 ft** figure agree. The upper parapet or roof-edge ledge beneath the ziggurat is **87.3–87.6 m**. The **89.45 m** roof statistic and **96.67 m** dense upper control both land on stepped roof treads. The physical reference for **110.03 m** remains unresolved. [Height evidence and method](landmarks/courthouse-height-reconciliation-v3.md)

## 7. Smaller site and storefront controls

- The Memorial colonnade follows the east arc by the Dome of Contemplation. Its approximate height is **3.6 ± 0.8 m** and the curved run is **63 ± 8 m**. Column spacing and exact endpoints remain unresolved. [Site feature controls](facades/civic-site-features-additions-v3.csv)
- PAMM has **67 hanging tubes** in **seven groups**. The engineer lists fabrication lengths of **8.53–15.54 m** and the museum gives a **13.72 m** maximum. The east and south placement envelopes allow for gaps between clusters. Individual hanger positions, actual tip clearances and the reason for the length discrepancy remain unverified. [Site feature controls](facades/civic-site-features-additions-v3.csv)
- The Frost Gulf Stream cone center is approximately **(−5624, −1116) ± 4 m**, using the roof cover as a proxy. The engineer gives a **30.48 m** nominal tank span and an **8.23 m** gross shell height. The Botanical Garden’s main koi pond and wetland envelope is approximately **27 × 18 m**, centered at **(−363, −2313) ± 5 m**. Exact cone and oculus centers, pond banks and as-built pond depth remain unverified. [Site feature controls](facades/civic-site-features-additions-v3.csv)
- The shortest mapped Police HQ–Old City Hall gap is **15.31 m**. The NOAA crop shows open space between the buildings. Trees and roof projection limit verification of exact wall clearance. Apply the scoped v3 site records by `feature_id`. [Site feature controls](facades/civic-site-features-additions-v3.csv)
- The Palace photo shows the signed street-side terrace at **1052 Ocean Drive** in 2019. Mango’s at **900 Ocean Drive** has a verified 2007 frontage and a 2023 doorway detail. Recent full exterior photos with an eligible licence remain unverified for both. Mango’s 2024 existing elevation records the central gate and storefront bays. Installation of the proposed glass storefront and canopy remains unverified. [Exterior photo supplement](photos/nightlife-exterior-photo-additions-v3.csv) · [Palace address history](https://palacesouthbeach.com/our-story/) · [Palace filing](https://miamibeach.novusagenda.com/agendapublic/AttachmentViewer.ashx?AttachmentID=65715&ItemID=28931#page=1) · [Mango’s existing elevation](https://media.democracy.cc/meetings/4615/attachments/5/plans-11-12-24_9d372a.pdf#page=9)

## 8. Interiors

Added **17 layout records** and **four verified photographs**. The layout records document Mango’s 2024 filed floor plan, Palace’s filed courtyard and frontage, M2’s Back Room and mezzanine, E11EVEN’s 2023 main and loft bar positions and circular stage, and the Clevelander’s patio bar. The images show Club Space’s DJ booth and event lighting, Mango’s historical bar-stage and the Clevelander’s open-air counter. Use the source dates for each configuration. [Layout supplement](interiors/venue-layout-additions-v3.csv) · [Interior photo supplement](interiors/venue-photo-additions-v3.csv)

A 2008 News Café plan establishes the historic patio and ground-floor bar arrangement. A current plan after the 2023 reopening remains unverified. Complete current plans for Twist, Kill Your Idol, Sugar, Kiki and Club Space also remain unverified, as do later Palace and Mango’s frontage layouts. [News Café historical plan](https://floridabuilding.org/fbc/commission/FBC_1008/Acc_Adv_Council/7_800_Ocean_Drive/800_Ocean_Dr_rev.pdf#page=28)
