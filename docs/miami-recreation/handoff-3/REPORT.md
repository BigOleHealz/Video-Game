# Miami recreation research handoff 3

Research checked December 11, 2026. This packet uses the IDs, local metre frame, and photo schema from the [handoff 2 report](../handoff-2/REPORT.md) and the [Miami Island specification](../../MIAMI-ISLAND.md). The branch starts from handoff 2 commit `def08960`. Apply additions alongside the prior files. The two `-v2` files add records to their corresponding handoff 3 tables.

## 1. Landmark photos

The two additions tables contain **59 licensed references to 58 images across 27 landmarks**. They provide a first image for 15 landmarks. The combined photo registers now have **41 landmarks with 3–5 references**, 50 with 1–2, 26 with zero, and one with six. Those are reference counts and include dated construction and historical views. The 91 view labels join by file-page URL to all 95 blank view rows in handoff 2. Two of the older images show postcard backs and are labeled accordingly.

| File | Rows | Evidence |
| --- | ---: | --- |
| [Landmark photos](photos/landmark-photos-additions.csv) | 43 | Published Commons licence, credit and available date. Visually estimated viewpoint. Includes Miami River Phase 1, LOFTY Brickell, Waldorf construction and South Beach frontages. |
| [Additional landmark photos](photos/landmark-photos-additions-v2.csv) | 16 | Same schema and provenance. Includes Brickell City Centre street context, Icon Brickell, LOFTY complex context and additional South Beach day and night views. |
| [Photo view labels](photos/photo-view-labels.csv) | 91 | Estimated from visual review. Broad labels such as `street-level` and `skyline` preserve uncertainty about the principal elevation. |
| [Official visual reference descriptions](photos/official-visual-references.csv) | 20 | Published project-page evidence for 17 projects. These link to public reference descriptions only. The files contain no third-party image bytes. |

**Okan, Baccarat, and Santander** have official concept or construction references but no verified reusable photo with a positive building match. The Santander model reference is the current Handel scheme with the diamond diagrid. The older KPF concept has different massing. The One Brickell Riverfront construction photo is the LOFTY and Standard development on **SW 7th Street**. Baccarat is a different riverfront project at **99 SE 5th Street**. [Okan developer](https://www.okantowermiami.com/press/), [Baccarat developer](https://baccaratmiamiresidences.com/gallery/), [Santander architect](https://www.handelarchitects.com/project/santander-tower).

The other mainland entries still missing licensed, positively matched photos are North Squared, 1428 Brickell, Mercedes-Benz Places, the two E11EVEN towers, Legacy, Una, Downtown 6th, Miami World Towers 1, Avant, Parkline South and both Downtown 5th shafts. North Squared remains a proposal. Several of the other projects have useful official references in the table. Younger construction imagery is mostly published without an open licence and some skyline angles cannot distinguish adjacent projects.

On the beach, Hispaniola lacks a verified photograph. The nine lifeguard entries other than 8th Street still lack a landmark-identified open street-level file in the photo register. All ten have a 2023 NOAA aerial photo reference with a measured roof-center location in the lifeguard table. Night and opposite-side views remain sparse for many landmarks.

## 2. Massing and site progress

| File | Rows | Evidence |
| --- | ---: | --- |
| [Massing additions](facades/massing-additions.csv) | 118 | 19 measured podium or lower-wing roofs and one estimated podium height. 18 published floor counts and 94 estimated gross floor pitches. Fourteen measured plan-envelope insets pair with estimated transition heights. Roof, crown and balcony cues carry their own evidence. |
| [Podium roof observations](facades/podium-roof-observations.csv) | 14 | Measured contiguous low roof planes inside known footprints. Podium association remains estimated. The four Brickell City Centre IDs share one geometry, and the two Brickell Heights IDs share another. |
| [Construction observations](facades/construction-observations.csv) | 3 | Two dated published floor milestones and mixed crane and cladding evidence. The evidence date applies to the source observation. |

Panorama's measured lower roof is **58.66 m above ground**. Four Seasons has representative lower roof parts at **27.63–28.59 m above ground**, and the architect describes a seven-storey podium. The Miami Tower owner identifies ten parking floors and an 11th-floor sky lobby, while LiDAR locates additional visible roof tiers at **72.22 m** and **113.98 m** above ground. Southeast Financial's **70.85 m** observation belongs to the separate Cube annex. The Wells Fargo lower wing is **81.45 m** above ground and includes a shared hotel and office complex transition. The **32.54 m** Brickell City Centre observation is a broad mapped complex roof plane. Shaft-specific podium elevations remain open. [NOAA LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), [Four Seasons architect](https://handelarchitects.com/project/four-seasons-tower?pagi=residential-for-sale), [Miami Tower owner](https://cpgcre.com/news/cpg-announces-over-80000-sf-leasing-at-miami-tower/), [Brickell City Centre architect](https://arquitectonica.com/architecture/project/brickell-city-centre/).

Okan's latest quantified developer-indexed milestone located here is **floor 50 in April 2026**. For 1428 Brickell the available evidence is **floor 30 in October**, two outboard tower cranes reported in September, and cladding underway several floors below the active deck in October. The November gallery supplies dated visuals without a numbered floor milestone. A December floor count and cladding limit could not be verified for either project. Mercedes-Benz Places has an official project stage and finished design reference, with the observed late-2026 floor, crane and cladding fields unresolved. [Okan updates](https://www.okantowermiami.com/press/), [1428 Brickell updates](https://1428brickell.com/construction-updates/), [Mercedes-Benz Places developer](https://jdsdevelopment.com/portfolio/mercedes-benz-places-miami).

Remaining gaps include exact floor-by-floor setbacks, balcony depths, most podium elevations, and the delineation of several shared bases. Gross floor pitch is an estimate derived from overall height and storey count.

## 3. South Beach

| File | Rows | Evidence |
| --- | ---: | --- |
| [South Beach height additions](landmarks/landmarks-southbeach-additions.csv) | 15 | Measured NOAA 2021 above-ground heights for all 15 blank entries. Five landmark or ensemble joins use OSM footprints. Ten towers use elevated unclassified roof returns and adjacent class-2 sand. |
| [Lifeguard towers](south-beach/lifeguard-towers.csv) | 10 | Measured 2023 roof-center positions, measured 2021 roof and sand heights, estimated roof form and palette from aerial imagery, and published city spacings. |
| [Ocean Drive streetscape](south-beach/ocean-drive-streetscape.csv) | 10 | Three published traffic or café policy records and seven visually estimated awning or lighting controls. |
| [Ocean Drive night lighting](south-beach/ocean-drive-streetscape-v2.csv) | 6 | Photo-derived lighting colours. Dates record the photographed appearance where supplied. |

The lifeguard measurements range from **4.55 to 5.60 m above sand**. Positions represent the 2023 image and can change when stations move. Roof colors and plans are visible overhead. Full wall and support palettes, any recent replacements and current nighttime light details remain incomplete. The 8th Street centennial installation has a separate date and source. The City Commission considered a seasonal closure between 5th and 15th Streets in 2026. A county-authorized implementation calendar was not verified. Café footprints and individual permits remain open. [NOAA imagery](https://www.fisheries.noaa.gov/inport/item/71599), [City Ocean Rescue](https://www.miamibeachfl.gov/city-hall/fire/ocean-rescue/lifeguard-towers/), [2026 City Commission](https://miamibeachfl.new.swagit.com/videos/400548).

## 4. Venue interiors

| File | Rows | Evidence |
| --- | ---: | --- |
| [Venue layouts](interiors/venues.csv) | 10 | Public guest-area descriptions and operator evidence for all requested venues. Two published area figures, two estimated footprint proxies and four published event capacities. Each number states which room, building or event configuration it describes. |
| [Venue photo references](interiors/venue-photo-references.csv) | 1 | Licensed Commons photograph of the Clevelander outdoor patio. Indoor images on venue pages serve as reference views where available. No reusable indoor image was positively matched. |

Bar positions are given by room or relationship where the operator describes them. Approximate usable area, room capacity and fixed stage locations remain open where documentation was unavailable. Clevelander's published square footage spans the hotel's event spaces. Its historic Pool + Patio capacity and M2's Main Room capacity have different scopes. [Clevelander events](https://www.clevelander.com/groups-events.htm), [M2 event spaces](https://www.m2miami.com/private).

## 5. Water edge

| File | Features or rows | Evidence |
| --- | ---: | --- |
| [Seawalls and shore types](water/seawalls-additions.geojson) | 69 | Published NOAA chart lines for Miami River, Brickell, Brickell Key, the South Beach bay side and the Venetians. Includes the CUSP sandy Atlantic trace. 44 crest proxies estimated from adjacent NOAA DEM terrain. |
| [NOAA chart soundings](water/bathymetry/soundings.csv) | 2,406 | Published S-57 SOUNDG depths from five cells, with approximate water-area labels. Of these, 3 sit in the Miami River channel vicinity, 26 in Government Cut, 176 near the ICW and 2,201 around Biscayne Bay and harbor approaches. |
| [Charted dredged areas](water/bathymetry/charted-dredged-areas.geojson) | 57 | Published ENC dredged-area footprints and DRVAL1 attributes. Includes Miami River **2.4 m MLLW**, the ICW **3.0 m MLLW project depth** in the relevant chart units, and Government Cut channel sectors. |
| [Marinas and docks](water/marinas-and-docks.csv) | 4 | Published River Landing coordinates, three measured OSM location references, and three published slip counts. Miami Beach Marina **400**, River Landing **10**, and the historical City count for Miamarina **130**. The Brickell pier row locates the mainland control nearest the Key. |

The charted wall types support visual massing. Crest estimates use a 2021 bare-earth grade proxy near the shoreline. Actual cap elevations, private walls and newer work still need surveys. There are two newly charted Brickell Key segments here alongside handoff 2's interpreted edge traces. No operating marina, named dock or slip count was confirmed on Brickell Key itself.

The depths retain **MLLW**. The modeled bed elevation uses Virginia Key's **MLLW − MSL = −0.342 m** as a regional approximation. The local conversion for adjacent ground is **y = NAVD88 + 0.272 m**. Do not treat the project-depth polygons or reported minimums as a flat bottom. The source records include older surveys. This is an extracted research dataset sourced from official NOAA charts. [NOAA chart catalog](https://www.charts.noaa.gov/ENCs/ENCs.shtml), [Virginia Key tide datums](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/8723214/datums.json?units=metric), [NOAA DEM](https://www.fisheries.noaa.gov/inport/item/76039).

## Validation and reuse

CSV row widths, geometry validity, baseline landmark joins, existing photo URL joins and duplicate IDs were checked. Spatial GeoJSON stores **[x,z] in local metres**, with x east and z south, in the project convention. Published values come from the linked source. Measured values are derived from imagery, elevation, or coordinates. Estimated values carry uncertainty in the appropriate field. Open image licences are per file. Public federal elevation and chart observations retain NOAA attribution. OpenStreetMap-derived positions retain ODbL attribution. County policy context is marked `county_reference_only`. No county GIS geometry or Google data was used in these additions.

The optional shops, station appearance and vehicle and boat fleet surveys were outside the completed research coverage.
