# South Beach public-tree composition sample

**Queried 2026-12-10** from the [City of Miami Beach Existing Tree Inventory Conditions](https://gis.miamibeachfl.gov/public/rest/services/gc/gc_TreeInventory/FeatureServer/0), a free public point layer. This is a **historical public-tree inventory**, with source GPS dates spanning 2013–2022; it omits private trees and cannot establish today's exact canopy. The city [describes the inventory program](https://www.miamibeachfl.gov/city-hall/environmental-sustainability/urban-forestry/). No tree point data or textures were imported into the game.

## Pilot sample

Area: WGS84 envelope **-80.140, 25.765, -80.125, 25.790** (South Beach pilot), using `geometryType=esriGeometryEnvelope`, `inSR=4326`, `spatialRel=esriSpatialRelIntersects`. The source returned **7,795 point IDs** and **76 species labels** after filtering attributes to that exact ID set.

| City species label | Recorded points | Share of pilot public-tree records |
| --- | ---: | ---: |
| Coconut Palm | 2,881 | 37.0% |
| Cabbage Palm | 752 | 9.6% |
| Live Oak | 478 | 6.1% |
| Montgomery Palm | 333 | 4.3% |
| Royal Palm | 282 | 3.6% |
| Brazilian Beauty Leaf | 232 | 3.0% |
| Sea Grape | 221 | 2.8% |
| Pigeon Plum | 201 | 2.6% |
| Mahogany | 183 | 2.3% |
| Green Buttonwood | 174 | 2.2% |

**5,100 of 7,795** records (**65.4%**) have a city species label containing the word “Palm.” That is a string-based grouping, not a botanical census of every palm family member. The [city's 2020 Urban Forestry Master Plan](https://docmgmt.miamibeachfl.gov/WebLink/edoc/266098/2020-CMB-Urban%20Forestry%20Master%20Plan.pdf?dbid=0&repo=CityClerk#page=31) reports **57% palms in its broader 2017 public-tree inventory**. The pilot area, dates, and counting methods differ, so the percentages need not match.

## Reproduction and a service-query inconsistency

1. Query the [layer's `/query` endpoint](https://gis.miamibeachfl.gov/public/rest/services/gc/gc_TreeInventory/FeatureServer/0/query) with the envelope above, `where=1=1`, and `returnIdsOnly=true`. This returned **7,795 IDs**, matching a separate `returnCountOnly=true` query.
2. Request `OBJECTID,TREE_SPECI` in pages of 1,000 with `orderByFields=OBJECTID` and `resultOffset=0,1000,...,7000`, `returnGeometry=false`. The paginated responses contained **7,797 unique rows**. Two `OBJECTID`s, **6310** and **6689**, were absent from the spatial query's ID set. Filter paginated rows against the returned IDs before tabulating; this resolves the count to **7,795**. A grouped `outStatistics` query also summed to 7,797, so the service's grouped/paginated spatial filtering is not fully consistent with its ID and count responses.
3. Count `TREE_SPECI` labels over the retained IDs; treat blank and misspelled labels as source data, not corrected species names.

## Game-use limit

Use these counts to set the **visual mix** of street and park vegetation in the South Beach pilot: many coconut palms, a substantial set of cabbage and other palms, and a smaller but real shade-tree layer. For exact placement, check the dated point against current orthophotos or field imagery; the inventory contains records up to 2022 only. Canopy diameter, trunk height, and private-property vegetation require separate data or authored approximation. The public REST layer has no explicit game-redistribution license; see the [rights register](../rights/rights-and-measurement-register.md) before bundling its point geometry.
