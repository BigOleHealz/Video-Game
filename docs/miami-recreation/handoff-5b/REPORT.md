# Miami recreation research handoff 5b

Research checked December 11, 2026. This handoff starts at `329c434ab88d2e35a7410bd8cddc4299326c8a91` on `codex/miami-specs-4b`. Its files contain linked evidence and derived research data. Earlier handoffs and source code remain in their original form.

## 1. Photo URL verification

All **272 distinct photo URLs** in the 301-row 4b attribution register received a network check. All **30 additions** were opened and visually reviewed. They resolve to 26 direct subject views, three views with the subject in context, and one Legacy site crop. The source audit marks 25 attribution rows pointing to seven distinct NOAA TIFFs as `ortho-tile`. HTTP 206 and the TIFF signature confirm the tile endpoints. Small site crops have their own classification. The Hispaniola Mapillary URL loaded its application shell. The underlying image and subject remain unverified. Inherited image reviews also flag historical prints, unlocated beach stands, the daylight image formerly labelled Infinity dusk, and the freestanding stand formerly assigned to Ocean Rescue Headquarters. [Attribution audit](photos/photo-attribution-v3.csv), [30 additions](photos/landmark-photos-additions-v3.csv), [inherited Commons review](photos/inherited-commons-subject-audit.csv), [other inherited sources](photos/inherited-non-commons-subject-audit.csv).

## 2. Hero tower night views

The hero register contains **11** tower-level looks, with **eight** verified open-photo subjects. Paramount Worldcenter uses a developer-published nighttime image. Waldorf Astoria uses a PMG concept, and Cipriani uses an architect’s twilight concept. All three have a visual lead and remain open-photo gaps. In the City Centre photo, blue roof bands sit on the Brickell Heights towers behind the complex. The EAST wordmark, Rise and Reach have their own records. Where a roof is obscured, the corresponding crown evidence is limited to the visible part of the frame. [Hero appearance](appearance/hero-night-looks.csv), [open photos](photos/hero-night-photo-additions.csv), [published visuals](photos/hero-visual-fallbacks.csv).

## 3. Ordinary evening appearance

The **106** other night records, together with the hero table, cover **117** landmark IDs. **49** landmarks have a verified open night photo, including shared photographs with separately identified buildings. The additional table records 27 new landmark-photo associations across 19 URLs. Ocean Drive supplied 19 of 20 open-photo records. Cardozo retains a hotel-published dusk view. Edison has an open full-dark facade photo and an unresolved camera time offset. Across the rest of the register, rows without an open image point to a published evening, design or daylight reference. Their evidence notes identify the remaining lighting gaps.

Miami Tower and Freedom Tower now use historical neutral-white frames. Miami Tower’s frame predates the 2012 LED retrofit. Freedom Tower’s frame predates the 2025 restoration and lacks a confirmed local capture time. Their current routine lighting remains unresolved. The Española Way event candidate was excluded after the convention program confirmed its date and location. Single captures establish visible states. Operating schedules and animation are recorded only when a source supports them. [Ordinary night looks](appearance/night-look-additions-v3.csv), [open photo additions](photos/ordinary-night-photo-additions.csv), [published visual references](photos/night-visual-fallbacks.csv), [Miami Tower lighting retrofit](https://www.colorkinetics.com/global/showcase/miami-tower), [Freedom Tower restoration](https://moad.mdc.edu/about/history/), [Española Way event program](https://www.usmayors.org/wp-content/uploads/2017/06/MiamiBeachAgendaLive061617.pdf#page=54).

## 4. Street-level views

**73** records cover the priority towers, the 63 low-count IDs, Freedom Tower and the 12 South Beach hotel targets. The brief did not name the 12 hotels individually. This pass used the five in the low-count set plus Avalon, Beacon, Crescent, Netherland, Shelborne, Tiffany and Winter Haven, which had unresolved frontage or side views in the earlier register.

The pass verified **92** open-photo associations across **88** distinct photo URLs. **44** associations are new to their landmark records. **37** landmarks have two referenced views, **18** have one, and **18** use link-only references. Two images can still show the same face, nearby bearings or only a partial view. The coverage table records that distinction. SLS LUX, Solitair, The Elser and Downtown 1st have approximate separations supported by recorded camera positions or headings. Cardozo and Essex House have street-facing pairs that favor different walls, and Shelborne gained a verified 2025 view of the restored entrance. Avenue’s inherited west-tower photo is assigned to the 1050 sibling. The 1060 target has a developer reference and still needs an open street view. [Coverage](photos/landmark-street-coverage.csv), [verified street views](photos/landmark-street-photo-views.csv), [published references and heights](photos/landmark-street-visual-fallbacks.csv).

## 5. Construction photographs and stage

Six open photographs establish actual 2025–26 construction at **LOFTY, Waldorf Astoria and Cipriani**. The other eight sites have exact link-only reports or project photographs. Legacy’s frame appears behind E11EVEN Beyond in the contractor’s May 2026 publication. The paired crane masts, partial glazing and exposed shell are visible. Legacy’s reported floor 16 and the photographed shell come from different evidence dates. Mercedes-Benz Places shows an early base and crane mast in October. Resumption remains unverified at both sites. The November Baccarat photograph provides later visual crane evidence. Its latest numbered frame observation remains March level 40 decking, with level 39 still being poured. The estimated L32–35 glazing band covers the visible face only. [Construction photos](photos/construction-photo-views.csv), [link-only source images](photos/construction-visual-fallbacks.csv), [stage register](massing/construction-stage-additions-v3.csv).

| Priority site | Framed level evidence | Glazing evidence | Crane evidence |
| --- | --- | --- | --- |
| Santander | About four elevated slab edges at the corner in the December image. Exact numbering open. | Bare diagrid and temporary protection in the views. Exact level open. | Two identifiable luffing-jib tower cranes. Further partially obscured boom unassigned. |
| Legacy | Reported stoppage around L16, shell confirmed in the May 2026 contractor frame. | Partial podium and lower-shaft glazing. Numbered limit open. | Two retained masts in the May publication, including one visible horizontal jib. |
| Mercedes-Benz Places | Grade and base visible in October. Numbered tower slab open. | Permanent facade installation remains unverified. | One visible mast in October, with horizontal trolley high-top type supported by earlier imagery. |
| Waldorf Astoria | At least L87 accessible during the October site visit. Ninth cube visibly under construction. | Glazing reported through the seventh cube in August. Exact top floor open. | Two visible luffing-jib tower cranes on October 19. |
| Baccarat | L40 active decking in March. Higher numbered slab open. | Approximate L32–35 on the photographed March face. | Two visible flat-top horizontal-jib tower cranes in November. |

The stage register dates crane observations separately when needed. The July Cipriani PNG has an unresolved screenshot provenance. Its September camera photo is the open construction reference retained for this handoff. [May contractor image](https://www.jm-a.com/about/news/e11even-beyond-topping-out/), [December Santander site report](https://floridayimby.com/2026/12/vertical-construction-advances-at-santanders-50-story-brickell-tower.html), [November Baccarat image](https://www.canziyal.com/post/baccarat-hotel-and-residences-miami-11-16-2026).

## 6. Lifeguard palettes

The palette table covers all **10** stands with wall and trim swatches and a painted stair stringer swatch. Each baseline photograph is City-published ground imagery with EXIF capture date July 10, 2023. The wall record includes all six visible bands at 12th Street. Exact tread finishes remain obscured at several stands and are described only where visible. The 2023 aerial colors are retained as reflectance and exposure values in their own fields. The City’s 8th Street commemorative repaint is recorded separately from the red, orange and yellow baseline. Its June 10, 2026 unveiling is documented and the date of any return to the baseline remains unverified. Shade and camera processing affect the estimated hex values. The 10th Street announcement supplies three named colors. Most manufacturer paint specifications remain open. [Palette table](appearance/lifeguard-colour-additions-v3.csv), [City directory](https://www.miamibeachfl.gov/city-hall/fire/ocean-rescue/lifeguard-towers/), [8th Street agenda item](https://miamibeachagenda.com/agenda/02/05/2026/C7X), [commemorative unveiling](https://www.miamibeachfl.gov/miami-beach-to-take-wraps-off-america-250-lifeguard-tower/).

## 7. Verification checks

### Downtown 6th height

CVU lists **175 m or 574 ft** for Downtown 6th and independently lists the same rounded height for LOFTY. The 174.96 m number was derived by converting 574 ft. It has the precision of the published source. The Downtown 6th shell contractor corroborates 574 ft above ground and publishes competing figures with different or unspecified datums. The developer’s March structural milestone uses **60** stories. Its current Central Tower page uses **58**, and CVU counts **54** above-ground floors. An exact reconciliation remains open. [Height verification](massing/downtown-6th-height-verification.csv), [Downtown 6th CVU](https://www.skyscrapercenter.com/building/downtown-6th/49725), [LOFTY CVU](https://www.skyscrapercenter.com/building/lofty-brickell/43173), [contractor record](https://www.lrstructural.com/projects/downtown-6th).

### Shaft setbacks

The 13-row shaft table gives sourced level and face anchors. Examples include Legacy’s south stepback on L40 and south projection on L45, 1428’s east-facing L66 terrace, and the north river-facing Baccarat podium deck on L12. Exact horizontal offsets remain unresolved. Santander’s upper recess schedule and several exact crown transitions remain open. LOFTY’s west shoulder and upper transition are identified in the 2022 design and need final-built dimension confirmation. Current E11EVEN material leaves Beyond’s L11 pool assignment unresolved. [Shaft verification](massing/shaft-shape-additions-v3.csv).

### Missing photo years

Tiffany’s HABS photo is **probably March 1980**. The exact caption identifies Walter Smalling Jr., and the surrounding indexes date the same survey to March 1980. The individual exposure is undated. The exact Jade photo is bounded to approximately **2004–2011**. The Wolfsonian exposure is bounded to **1997–2013**, with 2012 to early 2013 the probable interval. Both exact capture years remain open. [Capture year evidence](photos/capture-year-verification.csv).

### Transit order

The south-to-north Metromover order is **Financial District → Brickell → Tenth Street Promenade**. Their retained z positions are 1614.6 m, 1361.3 m and 1217.7 m. The live nodes independently reproduce separations of **396.92 m** and **143.62 m** south of Tenth Street. The separate Brickell Metrorail node is **26.26 m** south of Tenth Street. [Coordinate check](transit/brickell-station-order-verification.csv), [operator route map](https://www.miamidade.gov/resources/transportation_publicworks/documents/metromover-map.pdf).

### Transit platform levels

All **10** previously empty entries have platform heights above adjacent street. Tenth Street Promenade, Miami Worldcenter, Eleventh Street and School Board use published design dimensions. The other six are bounded estimates. Government Center has distinct lower Metromover and upper Metrorail estimates of **6.5 m** and **15.5 m**. The per-station evidence and ranges accompany each value. [Station register](transit/transit-stations-additions-v3.csv).
