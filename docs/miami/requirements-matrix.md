# Miami requirements traceability matrix

Every requirement for the real Miami area, where it comes from, and the ticket that delivers it. Built 2026-12-11 with ticket map v2 (epic [#1207]). The rule this matrix enforces: **if every ticket meets its own acceptance criteria, every requirement below is met.**

## How to use it

- **Building a ticket:** the ticket body's *Requirements covered* section lists the ids it owns. Every one must be true when the PR is done; the acceptance criteria are written to check them. Read the row here when a criterion is unclear.
- **Shared rows:** a row with several tickets is delivered jointly (for example an island's land, DEM ground and buildings). Each of those tickets' criteria say which part it delivers; the row is met when all of them are done.
- **Writing or splitting a ticket:** move the ids with the work and update the *Tickets* cell in the same docs PR. A row may sit on several tickets; none may sit on none.
- **A new requirement** (owner decision, new data, new spec section) gets a new row and a ticket in the same change. A row with no ticket is a bug in the plan.
- **Standing rule** rows apply to every Miami ticket through the rules block at the bottom of each ticket body: the owner merges Miami build PRs, one fresh subagent per landmark, real-game screenshots with a `?at=` link, handoff comments, no county data, budgets never raised, no new real lights, at most 8 vertex buffers.
- **Built** rows were delivered by MI0 (#1192, PR #1210) or MI1 (#1193, PR #1211), both merged, or MI2 (#1194, PR #1213, awaiting the owner), or MI4 rebuilt by F2 (#1570, awaiting the owner), or the island buildings (#1335, awaiting the owner), or the precision gate (#1645, awaiting the owner). Their tests guard them; later tickets must not break them.
- The *Tickets* column is generated from the ticket bodies' *Requirements covered* sections; regenerate it rather than hand-editing when many tickets change.

Sources: the spec `docs/MIAMI-ISLAND.md` and `docs/PLAN.md` (Deco District rows, `DECO-*`); the research packet `docs/miami-recreation/data/` (incl. `islands/`); the shipped landmark table `assets/miami/landmarks.json` (one row per landmark: its visual, crown and night notes); Codex handoff 2, `docs/miami-recreation/handoff-2/`; and gaps found while auditing the tickets (`ticket`, `AUD-*`).

## Totals

| Status | Requirements |
|---|---|
| Ticketed | 842 |
| Built | 92 |
| Standing rule | 30 |
| Ticketed + standing rule | 14 |
| Owner decision | 2 |
| Epic decision | 1 |
| **All** | **981** |

Open owner decisions are listed on epic [#1207] under *Questions for the owner*. Until one is answered, the ticket builds the default named in its body.

## `docs/MIAMI-ISLAND.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| SPEC-1-1 | South Beach from 5th to 17th Street and the Brickell/Downtown riverfront are recreated at 1:1 metre scale: every packet coordinate maps to the world by a plain shift, never rotated or scaled, and every footprint is extruded at its real height, never scaled. *(§1 (What the owner asked for))* | world | [#1193], [#1222], [#1223] | Ticketed |
| SPEC-1-2 | Miami is a brand-new separate area, not mixed into the existing map: no road links the two, and no Miami street, NPC route or data joins the existing world's. *(§1 (What the owner asked for))* | world | [#1193] | Built (MI1 merged) |
| SPEC-1-3 | Existing assets are reused wherever they fit (the reuse list in §8) before anything new is sourced. *(§1 (What the owner asked for))* | process | [#1227], [#1229], [#1277], [#1279], [#1320], [#1447], [#1449] | Ticketed |
| SPEC-1-4 | The spec and tickets carry enough context that a fresh agent can resume any phase from the issue alone (read the spec top to bottom; handoff comment at each milestone). *(§1 (What the owner asked for))* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-1-5 | Every build agent reads the pinned research packet (commit 7bc65fbefd09a31fcc61c169542a20e946df730a, docs/miami-recreation/data/: README.md, requirements.md, visual-specifications.md, measurement-notes.md and rights.md) before editing. *(§1 (What the owner asked for))* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-1-6 | Work happens on an isolated branch and preserves unrelated work and existing gameplay: nothing outside Miami changes unless the ticket names it. *(§1 (What the owner asked for))* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-1-7 | The packet's shared origin at Ocean Drive and 5th Street is the Miami frame's origin (packet local (0,0) = world MIAMI_ORIGIN). *(§1 (What the owner asked for))* | world | [#1193] | Built (MI1 merged) |
| SPEC-1-8 | Build priority is the Ocean Drive–Lummus Park–beach sequence, the Miami River mouth and Brickell Key, the major crossings and the skyline visible from the bay, before other dressing. *(§1 (What the owner asked for))* | process | [#1218], [#1219], [#1220], [#1223], [#1225], [#1227] | Ticketed |
| SPEC-1-9 | The Clevelander, Breakwater and Miami Tower spot checks run early (MI0 data tests and MI3 in game) to catch scale and placement errors. *(§1 (What the owner asked for))* | test | [#1192], [#1222], [#1223] | Ticketed |
| SPEC-1-10 | The skyline uses the packet's proposed game appearance (game_appearance_proposal) per landmark. *(§1 (What the owner asked for))* | data | [#1192], [#1332] | Ticketed |
| SPEC-1-11 | Waldorf Astoria, Cipriani and Baccarat are shown completed (appearance future-complete). *(§1 (What the owner asked for))* | visual | [#1288], [#1289], [#1290] | Ticketed |
| SPEC-1-12 | Okan Tower, 1428 Brickell and Mercedes-Benz Places show visible cranes and exposed unfinished floors, all three in one ?at=crane-sites view. *(§1 (What the owner asked for))* | visual | [#1291], [#1292], [#1293], [#1294] | Ticketed |
| SPEC-1-13 | Appearance choices are stored separately from factual 2026 status and from measured roof heights. *(§1 (What the owner asked for))* | data | [#1192], [#1288], [#1289], [#1290], [#1291], [#1292], [#1293] | Ticketed |
| SPEC-1-14 | Estimated dimensions and unresolved locations stay traceable (approximations register). *(§1 (What the owner asked for))* | data | [#1192], every ticket (rules block) | Built (MI0 merged) |
| SPEC-1-15 | County data is research reference only; county-derived assets never ship (on any branch) until commercial reuse is cleared. *(§1 (What the owner asked for))* | rights | [#1192], every ticket (rules block) | Built (MI0 merged) |
| SPEC-1-16 | The pilot (MI3 true-scale blockout) is built and verified, and the owner approves scale and placement, before anything is dressed or expanded. *(§1 (What the owner asked for))* | process | [#1225], [#1226] | Ticketed |
| SPEC-1-17 | Comparison views are captured from Ocean Drive, Lummus Park, the Miami River and Biscayne Bay beside linked reference photos. *(§1 (What the owner asked for))* | visual | [#1225] | Ticketed |
| SPEC-1-18 | Each phase reports what it built, what it checked and what it approximated. *(§1 (What the owner asked for))* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-1-19 | Miami build PRs are never merged or deployed without the owner's word. *(§1 (What the owner asked for))* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-1-20 | Doc and spec PRs for Miami merge on `CI passed` with `[skip render]` in the merge commit. *(§1 (What the owner asked for))* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-2-1 | The packet frame is converted exactly: origin WGS84 (−80.1319218, 25.7746580), UTM 17N, local x = E − 587042.398, z = 2851015.762 − N, x east, z south, y up; NAVD88 elevations absolute. *(§2 (The research packet))* | data | [#1192], [#1193] | Built (MI0 merged, MI1 merged) |
| SPEC-2-2 | The island supplement (4 m bare-earth terrain for 17 areas, 5,556 footprint parts, 1,084 street segments, 219 bridge deck samples, 34 landmark/waterfront controls) is ingested MI0-style. *(§2 (The research packet))* | data | [#1216], [#1335], [#1336], [#1338], [#1339] | Ticketed (#1335: island buildings tagged and Key Biscayne/southern Virginia Key ingested) (#1336: island land, streets, public realm and the 34 controls ingested) |
| SPEC-2-3 | The island supplement's placement checks (islands/requirements.md#placement-checks: shared frame with cuts and marina mouths open, low relief medians, distinct crossings, recognisable island access, dated roofs) are run against the build. *(§2 (The research packet))* | test | [#1216], [#1335], [#1336] | Ticketed (#1335: the five checks run and reported (pass or pending #1336/#1338/#1339) in approximations.md) (#1336: check 1 (frame, cuts and mouths) now passes) |
| SPEC-2-4 | Bathymetry (water depth) for the bay, Government Cut, the Miami River and marinas, a pilot gap, is sourced or approximated and listed. *(§2 (The research packet))* | data | [#1193], [#1344] | Ticketed |
| SPEC-2-5 | Seawall geometry, a pilot gap, is ingested with estimated crests where unmeasured and the survey gap ticketed. *(§2 (The research packet))* | data | [#1217], [#1341], [#1343] | Ticketed (data part built: #1341 waterfront.json types every edge with its crest basis; unmeasured crests are flagged estimates, survey #1343) |
| SPEC-2-6 | Surveyed dune lines are missing from the packet: the dune line used is approximated from the coastal sections/orthophoto and listed in the register. *(§2 (The research packet))* | data | [#1218] | Ticketed |
| SPEC-2-7 | Bridge undersides and station envelopes (pilot gaps) are approximated and every such guess listed in the register. *(§2 (The research packet))* | data | [#1227], [#1228], [#1229], [#1230], [#1470], [#1471] | Ticketed |
| SPEC-2-8 | Distinct new tower shafts (a pilot gap) are not guessed silently: shafts drawn from photos are listed as visual approximations. *(§2 (The research packet))* | data | [#1288], [#1289], [#1290], [#1291], [#1292], [#1293], [#1345], [#1452], [#1453] | Ticketed |
| SPEC-2-9 | Area sizes hold at 1:1: South Beach 5th–17th ≈1.95 km N–S × 1.45 km West Ave to sand; Brickell/Downtown 2.6 × 4.9 km; ≈3.9 km of open bay between; whole area ≈9 × 5.6 km. *(§2 (The research packet))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-1 | MIAMI_ORIGIN is world (4500, 4100) and world = local + MIAMI_ORIGIN. *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-2 | Detail-area bounds: South Beach world x 3441..4895 (sand to ~5000), z 2145..4118; Brickell/Downtown x −3024..−450, z 2188..7045. *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-3 | MIAMI_SEA is x −3600..5360, z 1900..7500 and MIAMI_CHANNEL is x 600..5360, z 520..1900. *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-4 | The four backdrop keys (x −621..446, z 590..1130) stay as scenery west of the channel. *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-5 | About 1.7 km of open sea separates Isla Larga's south tip (z 154) from Miami Beach's north tip (~z 1850), with no road link. *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-6 | Miami's lands, roads and districts live under shared/world/miami/ and its streets/NPC routes never join the existing map's graphs. *(§3 (Where it goes))* | world | [#1193], [#1314], [#1450], [#1501], [#1503] | Ticketed |
| SPEC-3-7 | The airport island (x 160..750, z 240..445), Cayo Pilar (x 305..985, z −250..320), the casino pocket rooms (z 125..212), the barrier island and the Strip are untouched. *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-8 | No far region lies inside or touches the Miami sea; everything inside the Miami walls is a real solid Land and nothing Miami goes through moveIn(). *(§3 (Where it goes))* | world | [#1193] | Built (MI1 merged) |
| SPEC-3-9 | Miami Beach ends at a natural inlet at the Collins Canal (Dade Blvd), ~300 m north of 17th St, as a real beach and land tail; no Mid-Beach land in the channel. *(§3 (Where it goes))* | world | [#1193], [#1218] | Ticketed |
| SPEC-3-10 | The mainland beyond the detail areas (Little Havana, the Roads, Edgewater) is real Land to the sea wall with low-detail solid massing (kit far shell from the same footprints) and roads ending in closed ramps or dead ends. *(§3 (Where it goes))* | world | [#1219], [#1221], [#1416], [#1417], [#1418], [#1419], [#1420] | Ticketed |
| SPEC-3-11 | Past the west and north walls the mainland may continue as a far region meeting the Westshore backdrop (ends z 1780), with that seam exempt from farLandEdge so aircraft over playable Brickell aren't pushed back. *(§3 (Where it goes))* | world | [#1421] | Ticketed |
| SPEC-3-12 | The MacArthur Causeway is driveable and links Downtown to South Beach via Watson Island. *(§3 (Where it goes))* | gameplay | [#1227] | Built (F2 #1570, PR awaiting the owner) |
| SPEC-3-13 | Watson, Star, Palm, Hibiscus, Dodge (PortMiami) and Fisher are real solid Lands with real outlines and low-detail dressing: boats run aground on them and players can land. *(§3 (Where it goes))* | world | [#1193], [#1482], [#1486], [#1487], [#1488], [#1489], [#1494], [#1495] | Ticketed |
| SPEC-3-14 | The Venetian and Rickenbacker causeways exist as short driveable stubs that end cleanly at the edge. *(§3 (Where it goes))* | gameplay | [#1231] | Built (F2 #1570, PR awaiting the owner) |
| SPEC-3-15 | South Pointe (south of 5th St, outside the packet) is a simplified park plus the Government Cut jetty from Overture/OSM. *(§3 (Where it goes))* | world | [#1218], [#1436] | Ticketed |
| SPEC-4-1 | Free Roam rooms offer 'Start in Miami' next to the usual spawn (home screen and lobby), server-validated like ?at=. *(§4 (Getting there))* | gameplay | [#1311] | Ticketed |
| SPEC-4-2 | ?at= places drop a player straight into Miami. *(§4 (Getting there))* | gameplay | [#1225], [#1515] | Ticketed |
| SPEC-4-3 | Players who die in Miami respawn at a Miami spawn via a per-player respawn region (not room.spawnPoint()). *(§4 (Getting there))* | server | [#1312] | Ticketed |
| SPEC-4-4 | Ferry docks on the main map at Isla Larga town AND at the city's waterfront, each with a 'Ferry to Miami Beach / Downtown Miami' prompt via pressHint plus a phone button. *(§4 (Getting there))* | gameplay | [#1508], [#1509] | Ticketed |
| SPEC-4-5 | The ferry moves only players on foot, after a short fade, to the matching Miami dock (Miami Beach Marina by 5th St, or Bayside), and the reverse trip runs from the Miami docks. *(§4 (Getting there))* | gameplay | [#1509] | Ticketed |
| SPEC-4-6 | Ferry travel is server-authoritative: the server validates the dock and a cooldown. *(§4 (Getting there))* | server | [#1509] | Ticketed |
| SPEC-4-7 | The channel joins the seas so jet skis (36 m/s, ~2.5 min city to South Beach), boats, helicopters and jets can travel to Miami. *(§4 (Getting there))* | gameplay | [#1193] | Built (MI1 merged) |
| SPEC-4-8 | The Miami skyline stands on the horizon from the city as a target. *(§4 (Getting there))* | visual | [#1306] | Ticketed |
| SPEC-5-1 | No county-derived data is committed to any branch (the repo is public and main deploys). *(§5 (Rights))* | rights | [#1192], every ticket (rules block) | Built (MI0 merged) |
| SPEC-5-2 | Footprints come from Overture buildings, OSM-sourced features only (ODbL), read from the Overture S3 GeoParquet with a bbox filter. *(§5 (Rights))* | rights | [#1192], [#1335] | Built (MI0 merged; #1335 PR awaiting the owner: Key Biscayne and southern Virginia Key from Overture, OSM only) |
| SPEC-5-3 | OSM-vs-county footprint match is measured in a local report only. *(§5 (Rights))* | rights | [#1192] | Built (MI0 merged) |
| SPEC-5-4 | CREDITS.md carries '© OpenStreetMap contributors' (ODbL) and the NOAA credits; the derived footprint file is ODbL. *(§5 (Rights))* | rights | [#1192] | Built (MI0 merged) |
| SPEC-5-5 | Heights are measured per footprint from NOAA 2021 LiDAR (class-6 roof P90 minus class-2 ground P50 in a ring), falling back in order to OSM height, OSM building:levels × 3.2 m, published height, then an area-based estimate; every value carries its source. *(§5 (Rights))* | data | [#1192], [#1335] | Built (MI0 merged; #1335 PR awaiting the owner: buildings-beyond.json heights by the same chain) |
| SPEC-5-6 | Towers finished or changed after 2021 use the published height, not the 2021 LiDAR roof. *(§5 (Rights))* | data | [#1192], [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463], [#1464] | Ticketed |
| SPEC-5-7 | Street widths come from OSM width/lanes, else lanes × 3.3 m plus parking; county pavement widths are a local cross-check only. *(§5 (Rights))* | rights | [#1192], [#1336], [#1450] | Ticketed (#1336: island streets: OSM width/lanes else class default) |
| SPEC-5-8 | Shoreline, river and island outlines come from NOAA CUSP, simplified. *(§5 (Rights))* | data | [#1193], [#1218], [#1219] | Ticketed |
| SPEC-5-9 | Parks, beach and paths come from OSM/Overture land use and paths, never the packet's county parks-beach.geojson. *(§5 (Rights))* | rights | [#1192], [#1299], [#1439], [#1446], [#1468] | Ticketed |
| SPEC-5-10 | Bridge decks use NOAA LiDAR deck elevations re-stationed along OSM bridge ways plus FHWA public inventory lengths and widths; the deck table's county Bridge GIS x/z axes are not shipped. *(§5 (Rights))* | rights | [#1227], [#1228], [#1229], [#1230], [#1339] | Ticketed |
| SPEC-5-11 | Landmark facts (heights, years, styles, statuses) come from the packet CSVs; landmark positions come from the OSM footprint, packet site_x/z cross-check only. *(§5 (Rights))* | rights | [#1192] | Built (MI0 merged) |
| SPEC-5-12 | Reference photos stay links (in issues/tables) and are never committed. *(§5 (Rights))* | rights | [#1192], [#1332] | Ticketed |
| SPEC-5-13 | Metrorail/Metromover geometry comes from OSM railway ways and stations; the packet GTFS shapes are cross-check only; guideway heights from the LiDAR samples. *(§5 (Rights))* | rights | [#1300], [#1471], [#1472], [#1473] | Ticketed |
| SPEC-5-14 | County data is used only by an offline cross-check tool that prints each shipping footprint's and height's distance from the county's, never as an input to built files. *(§5 (Rights))* | rights | [#1192] | Built (MI0 merged) |
| SPEC-5-15 | If the county grants written permission, MI0's importer can switch footprint source with one flag. *(§5 (Rights))* | data | [#1192], [#1335] | Ticketed (#1335: `--footprints osm|county` in footprint_source.py, county refused without `--county-clearance`; beyond.py has a county loader, build.py refuses county until MI0 gets one) |
| SPEC-6-1 | Miami data in assets/miami/ is built by the asset pipeline into compact binary and read by shared code by manifest id; the server holds the static tables once per process (shared across rooms). *(§6 (Data model and traceability))* | data | [#1192], [#1222], [#1223], [#1551] | Ticketed |
| SPEC-6-2 | Each MiamiBuilding has id 'sb-<osm way id>'/'bk-<osm way id>', district, outline in world metres, roofM, roofSource (lidar-2021\|osm-height\|osm-levels\|published\|planned\|estimate), roofConfidence (measured\|published\|estimated) and optional landmark key. *(§6 (Data model and traceability))* | data | [#1192] | Built (MI0 merged) |
| SPEC-6-3 | Each MiamiLandmark has key, realName, realAddress, gameName, status2026, statusEvidenceDate, appearance, measuredRoofM/publishedHeightM/plannedHeightM kept apart (never merged) and source URLs. *(§6 (Data model and traceability))* | data | [#1192], [#1332] | Ticketed |
| SPEC-6-4 | Packet appearance maps existing_completed→existing, future_complete→future-complete, cranes_unfinished_floors→construction, omit_proposed→omit, undecided→existing at its 2021 LiDAR state if built then else omit (listed in the register); cleared-lot is ours. *(§6 (Data model and traceability))* | data | [#1192] | Built (MI0 merged) |
| SPEC-6-5 | Waldorf and Baccarat keep status2026 under_construction and Cipriani structurally_topped_out beside appearance future-complete. *(§6 (Data model and traceability))* | data | [#1192], [#1288], [#1289], [#1290] | Ticketed |
| SPEC-6-6 | A test fails if any landmark's appearance is set without its status, or if a status is edited to match an appearance. *(§6 (Data model and traceability))* | test | [#1192] | Built (MI0 merged) |
| SPEC-6-7 | Future-complete towers are built to their published/planned height (Waldorf Astoria 317 m) while measuredRoofM keeps the measured value. *(§6 (Data model and traceability))* | data | [#1288], [#1289], [#1290] | Ticketed |
| SPEC-6-8 | docs/miami/approximations.md is generated by MI0's tool and updated by every phase with every estimated height, unmatched footprint, point-placed landmark and appearance choice. *(§6 (Data model and traceability))* | data | [#1192], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1416], [#1417], [#1418], [#1419], [#1420], every ticket (rules block) | Ticketed + standing rule |
| SPEC-6-9 | The register also lists every visual approximation a phase makes (shaft footprints guessed from photos, invented storefronts, vegetation density). *(§6 (Data model and traceability))* | data | [#1356], [#1445], every ticket (rules block) | Ticketed + standing rule |
| SPEC-6-10 | A unit test fails if a building with roofConfidence 'estimated' is missing from the register. *(§6 (Data model and traceability))* | test | [#1192] | Built (MI0 merged) |
| SPEC-6-11 | Park Central, Delano main tower and Congress roof heights are resolved (Park Central 22.23 m, Delano 46.01 m, Congress 12.00 m) and spot-checked. *(§6 (Data model and traceability))* | data | [#1333] | Built (#1333: `landmarks.json` measuredRoofM 22.23 / 46.01 / 12.00 m on ways 255394411, 263592326, 380875534, our LiDAR; rows in the Spot checks table and `miami-data.test.ts`) |
| SPEC-6-12 | The Raleigh (1775 Collins), outside the packet footprint pilot but inside the land tail, comes from OSM. *(§6 (Data model and traceability))* | data | [#1264] | Ticketed |
| SPEC-6-13 | Brickell towers without a verified photo are listed and photo research requested. *(§6 (Data model and traceability))* | data | [#1332], [#1345] | Ticketed |
| SPEC-6-14 | Brickell City Centre's three shafts (one shared podium polygon) use the three LiDAR roof samples as shaft centres. *(§6 (Data model and traceability))* | data | [#1192], [#1284] | Ticketed |
| SPEC-6-15 | North Squared is omitted (proposed only) and no omitted landmark claims a standing building. *(§6 (Data model and traceability))* | data | [#1192] | Built (MI0 merged) |
| SPEC-6-16 | The Mandarin Oriental site on Brickell Key is a cleared, fenced lot (appearance cleared-lot, status2026 demolished April 2026 kept), listed in the register; the two replacement towers stay undecided and unbuilt. *(§6 (Data model and traceability))* | visual | [#1298], [#1467] | Ticketed |
| SPEC-6-17 | Most of the 1,112 estimated Brickell heights are replaced by the LiDAR pass. *(§6 (Data model and traceability))* | data | [#1192] | Built (MI0 merged) |
| SPEC-6-18 | MI0 spot-check tests: Clevelander 20.53 m at world (4598.37, 3426.48); Breakwater 15.78 m (lower part 11.33 m) at (4584.30, 3510.66); Miami Tower 184.10 m roof part under 190.5 m top at (−1459.72, 4413.20); Carlyle 16.07 m; BCC Rise 158.28, EAST 156.06, Reach 158.36 m; Four Seasons 236.7 m; Panorama 252.0 m. *(§6 (Data model and traceability))* | test | [#1192] | Built (MI0 merged) |
| SPEC-6-19 | The same spot checks pass in the game in MI3 (South Beach set and Brickell set). *(§6 (Data model and traceability))* | test | [#1222], [#1223] | Ticketed |
| SPEC-6-20 | Spot-check tolerances: position within 3 m of the packet centroid (shoreline within 5 m), roof within 0.5 m of a LiDAR value; published/county-model values bound the built height; crowns and signs may exceed the roof; a failure blocks the phase. *(§6 (Data model and traceability))* | test | [#1192], [#1218], [#1222], [#1223] | Ticketed |
| SPEC-7-1 | Game y = NAVD88 − MSL_NAVD88, with MSL_NAVD88 measured from NOAA's Virginia Key tide-station datums (the open question closed) and kept as one constant in shared/world/miami/frame.ts. *(§7 (Game heights and ground))* | data | [#1193], [#1217], [#1338] | Ticketed |
| SPEC-7-2 | Ground stays flat slabs per land polygon (cheap on the server) except a 4 m-step heightfield where it slopes: the beach, bridge approaches, Brickell Key and river edges. *(§7 (Game heights and ground))* | server | [#1193], [#1217], [#1338] | Ticketed |
| SPEC-7-3 | The Atlantic beach is graded from the three coastal sections (dune line, ~103/134/112 m of sand, waterline), cross-sections within 1 m of the controls. *(§7 (Game heights and ground))* | world | [#1218] | Ticketed |
| SPEC-7-4 | Hard quays line the Miami River and Brickell Key (river south-bank top ~1.08 m NAVD88), with wall height and material approximated and listed. *(§7 (Game heights and ground))* | world | [#1219], [#1465], [#1466] | Ticketed |
| SPEC-7-5 | Shores elsewhere are sandy or riprap per the orthophoto, every waterfront edge typed. *(§7 (Game heights and ground))* | world | [#1218], [#1341] | Ticketed (data part built: #1341 types all 103.0 km of CUSP shore in the sea; 57 km by rule, not from the orthophoto) |
| SPEC-7-6 | Miami has its own seabed bank function (bay ~2–4 m, deeper river and Government Cut channels, Atlantic shelf as today's offshore drop) merged into the seabed lookup. *(§7 (Game heights and ground))* | world | [#1193], [#1344] | Ticketed |
| SPEC-8-1 | shared/world/miami/frame.ts exports MIAMI_ORIGIN, toWorld, toLocal, MSL_NAVD88 and the detail-area bounds. *(§8 (Engineering plan))* | world | [#1193] | Built (MI1 merged) |
| SPEC-8-2 | SEA_BOUNDS grows by MIAMI_SEA and MIAMI_CHANNEL, seaWalls() is a general union-of-rectangles outline with a test that no wall stands inside another rectangle, and AIRSPACE_MARGIN stays tied to the walls. *(§8 (Engineering plan))* | world | [#1193] | Built (MI1 merged) |
| SPEC-8-3 | Aircraft are bounded by the sea's union of rectangles plus margin (not landBounds(LANDS)); offshore.test uses the general walls; the east wall is 5360 everywhere. *(§8 (Engineering plan))* | world | [#1193] | Built (MI1 merged) |
| SPEC-8-4 | Miami lands use outlines and their own map tiles and are excluded from bakeShoreField and bakeMap. *(§8 (Engineering plan))* | visual | [#1193], [#1225], [#1513] | Ticketed |
| SPEC-8-5 | The underwater quad, the far sea's reach and the skyline planner's 2,600 m limit extend to the Miami sea without raising Low's counts. *(§8 (Engineering plan))* | perf | [#1193] | Built (MI1 merged) |
| SPEC-8-6 | Miami lands carry Land.far so city traffic and pedestrians never spawn there. *(§8 (Engineering plan))* | world | [#1193] | Built (MI1 merged) |
| SPEC-8-7 | Every shared/net codec is audited so z up to 7,500 and x down to −3,600 round-trip, with a round-trip test per codec touched. *(§8 (Engineering plan))* | net | [#1193] | Built (MI1 merged) |
| SPEC-8-8 | A Room-owned MiamiZone builds Miami's colliders when a player first comes within 1.5 km of the Miami sea and disposes them 60 s after the last player leaves. *(§8 (Engineering plan))* | server | [#1193] | Built (MI1 merged) |
| SPEC-8-9 | Miami's street graph, NPCs and destruction tables are also built by the MiamiZone on activation and freed on its dispose; an idle room holds only the static shared tables. *(§8 (Engineering plan))* | server | [#1194], [#1450], [#1501], [#1503], [#1504], [#1505], [#1539] | Ticketed |
| SPEC-8-10 | Idle room memory and tick stay unchanged within noise (perf:server and the memory harness), and the active-zone cost is recorded in the epic for every phase that adds server work. *(§8 (Engineering plan))* | perf | [#1193], [#1507] | Ticketed |
| SPEC-8-11 | The client prediction world builds Miami colliders only near the local player (deferIsles/buildIslesNear) and frees them when the player leaves. *(§8 (Engineering plan))* | perf | [#1193] | Built (MI1 merged) |
| SPEC-8-12 | Server start-up warm-up never activates the Miami zone. *(§8 (Engineering plan))* | server | [#1193], [#1507] | Ticketed |
| SPEC-8-13 | If an active zone can't fit with two rooms in 512 MB, apply a per-room cap (one room per process activates Miami; others show it as backdrop) rather than raising a budget. *(§8 (Engineering plan))* | server | [#1507] | Ticketed |
| SPEC-8-14 | Miami geometry, textures and props are a lazy dynamic-import chunk loaded only within MIAMI_RANGE (~2 km of the detail areas). *(§8 (Engineering plan))* | perf | [#1193], [#1361] | Ticketed |
| SPEC-8-15 | Medium's first download (15 MB, ~0.65 MB headroom) does not change. *(§8 (Engineering plan))* | perf | [#1193], [#1361] | Ticketed |
| SPEC-8-16 | Inside the zone content loads per 64 m cell (shared/world/cells.ts) and each cell's dispose() frees everything (soak/leak test). *(§8 (Engineering plan))* | perf | [#1360] | Ticketed |
| SPEC-8-17 | Kit facades are merged per material per block with windows in the facade shader; flora are cards; dressing is instanced. *(§8 (Engineering plan))* | perf | [#1279], [#1349], [#1350], [#1351], [#1352], [#1353], [#1354], [#1355], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1445] | Ticketed |
| SPEC-8-18 | Building distance tiers: near (<150 m Low / <300 m Medium) full kit facades; mid the kit far shell; far one merged massing mesh per district with baked window texture; past the far plane the skyline proxy. *(§8 (Engineering plan))* | perf | [#1357], [#1416], [#1417], [#1418], [#1419], [#1420], [#1424] | Ticketed |
| SPEC-8-19 | The skyline proxy draws the ~70 towers as prisms with crowns reusing skyline-towers.ts types and night window lighting, through squeezePastFar() and registered with farLayers.add() so it hides under water. *(§8 (Engineering plan))* | visual | [#1306] | Ticketed |
| SPEC-8-20 | Waldorf (317 m) reads from spawn 4–5 km away. *(§8 (Engineering plan))* | visual | [#1306] | Ticketed |
| SPEC-8-21 | Low spawn triangles stay under 800k, the proxy budgeted against a matching cut. *(§8 (Engineering plan))* | perf | [#1306] | Ticketed |
| SPEC-8-22 | No new real lights: neon and tower windows are emissive and __game.lightKeyChanges stays 0. *(§8 (Engineering plan))* | perf | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-8-23 | Every mesh has at most 8 vertex buffers. *(§8 (Engineering plan))* | perf | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-8-24 | One-off bakes (window textures, merged massing) run inside withSyncPipelines. *(§8 (Engineering plan))* | perf | [#1306], [#1357], [#1424] | Ticketed |
| SPEC-8-25 | Dropped clones call releaseClone(). *(§8 (Engineering plan))* | perf | [#1360] | Ticketed |
| SPEC-8-26 | Heavy node builds are deferred and nothing heavy is built near the origin on frame 1. *(§8 (Engineering plan))* | perf | [#1193] | Built (MI1 merged) |
| SPEC-8-27 | Landmarks (20 South Beach hotels, nightlife venues, Brickell/Downtown hero towers) are hand-written facade records: massing, setbacks, crowns, bays storey by storey, parody signs, colours, from footprint, visual specs and photos. *(§8 (Engineering plan))* | visual | [#1235], [#1236], [#1237], [#1238], [#1240], [#1241], [#1242], [#1243], [#1244], [#1245], [#1246], [#1247], [#1248], [#1249], [#1250], [#1280], [#1281], [#1282], [#1283], [#1284], [#1285] | Ticketed |
| SPEC-8-28 | Every other footprint is built at its real shape and height, dressed by the kit by type and era (Deco low-rise, MiMo, 1950s–70s condo slab, glass tower, parking deck, house), seeded by id, never scaled. *(§8 (Engineering plan))* | visual | [#1296], [#1297], [#1348], [#1349], [#1350], [#1351], [#1352], [#1353], [#1354], [#1359], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1416], [#1417], [#1418], [#1419], [#1420] | Ticketed |
| SPEC-8-29 | The tower kit grows skyline-towers.ts (13 types, floor lighting, interior mapping) to street detail (podiums, balcony bands, fins, crowns, lobby glazing) and each hero overrides the generic type. *(§8 (Engineering plan))* | visual | [#1385], [#1422], [#1423] | Ticketed |
| SPEC-8-30 | A construction kit (exposed slab edges and columns, formwork, safety netting, hoist, emissive night work lights, partial glazing by floor range) and a tower crane (CC0/CC BY model first, code-built only if none fits) exist. *(§8 (Engineering plan))* | visual | [#1454], [#1455] | Ticketed |
| SPEC-8-31 | Ocean Drive and Collins hotels, the clubs and the Washington Avenue heroes are destructible through lazy per-district destruction tables (MI2). *(§8 (Engineering plan))* | gameplay | [#1194], [#1325], [#1535], [#1536], [#1537] | Ticketed |
| SPEC-8-32 | Towers and kit buildings stay solid (no destruction chunks). *(§8 (Engineering plan))* | perf | [#1325], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1535], [#1536], [#1537] | Ticketed |
| SPEC-8-33 | If MI2 can't meet the rebuilds.test gate, heroes ship solid and destruction switches on later. *(§8 (Engineering plan))* | test | [#1194], [#1325] | Ticketed |
| SPEC-8-34 | Real names for streets, neighbourhoods, parks, beaches, bridges, causeways, rivers, islands and public buildings (Freedom Tower, Stephen P. Clark Center, Government Center). *(§8 (Engineering plan))* | names | [#1441], [#1464], [#1469], [#1514], every ticket (rules block) | Ticketed + standing rule |
| SPEC-8-35 | Parody names for every hotel, club, restaurant, shop, developer brand and branded tower; no real brand string ships. *(§8 (Engineering plan))* | names | [#1342], [#1356], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], every ticket (rules block) | Ticketed + standing rule (data part built: #1342 generates every business name, a test hashes them against the real ones) |
| SPEC-8-36 | The Deco spec's decided South Beach parody table carries over whole (Clevelander→Brooklyner, Colony→Coloni, Breakwater→Breakwaiter...). *(§8 (Engineering plan))* | names | [#1192] | Built (MI0 merged) |
| SPEC-8-37 | Brickell's Waldorf Astoria gets a parody different from 'Wallsdorf Towers'. *(§8 (Engineering plan))* | names | [#1288] | Ticketed |
| SPEC-8-38 | Branded towers (Four Seasons, Waldorf Astoria, Baccarat, Cipriani, Mercedes-Benz Places, Aston Martin, Paramount, SLS, W, E11EVEN, Okan, Brickell City Centre) get parody names chosen in their ticket and listed in the landmark table, owner may veto. *(§8 (Engineering plan))* | names | [#1266], [#1280], [#1281], [#1282], [#1283], [#1284], [#1285], [#1288], [#1289], [#1290], [#1291], [#1293], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463], [#1515] | Ticketed |
| SPEC-8-39 | Code identifiers use `miami` (shared/world/miami/, client/src/miami/, tools/miami/), never the game's name. *(§8 (Engineering plan))* | names | [#1192], [#1193] | Built (MI0 merged, MI1 merged) |
| SPEC-8-40 | Palms and trees reuse the existing palm/tree assets. *(§8 (Engineering plan))* | visual | [#1277], [#1445], [#1446] | Ticketed |
| SPEC-8-41 | Traffic, parked cars and pedestrians reuse the existing car models and Rocketbox characters. *(§8 (Engineering plan))* | visual | [#1501], [#1502], [#1504], [#1517] | Ticketed |
| SPEC-8-42 | Beach loungers/umbrellas, the lifeguard-stand logic, Caffè Lanterna café furniture, the Beach Club party system and SWIM_POOLS are reused. *(§8 (Engineering plan))* | visual | [#1277], [#1320], [#1324], [#1447], [#1449], [#1532] | Ticketed |
| SPEC-8-43 | Club interiors reuse the Club Lucero interiors and drinks system. *(§8 (Engineering plan))* | gameplay | [#1316], [#1317], [#1318], [#1319], [#1323], [#1520] | Ticketed |
| SPEC-8-44 | The Brickell Avenue bridge reuses the drawbridge system; MacArthur and I-395 reuse the Isla highway viaduct and ramps code. *(§8 (Engineering plan))* | gameplay | [#1227], [#1229], [#1233] | Ticketed |
| SPEC-8-45 | Marine growth on piles and seawalls and the beach swash/wrack shader are reused on Miami piles, quays and beaches. *(§8 (Engineering plan))* | visual | [#1218], [#1227], [#1277], [#1298], [#1446], [#1465], [#1466] | Ticketed |
| SPEC-8-46 | Neon uses signs.ts canvas text; towers reuse skyline tower types; existing stucco/glass/concrete material sets are used before any new set. *(§8 (Engineering plan))* | visual | [#1234], [#1279], [#1356], [#1558] | Ticketed |
| SPEC-8-47 | New assets are sourced first from CC0 (ambientCG, Poly Haven) then CC BY (Sketchfab), each recorded in CREDITS.md with `pnpm assets:credits` run; no Megascans/Fab and no stylised low-poly packs. *(§8 (Engineering plan))* | rights | [#1234], [#1454], [#1498], [#1499], [#1516], [#1558] | Ticketed |
| SPEC-8b-1 | Island areas get an MI0-style intake applying §5's shipping-source rules, comparing existing placements with the research controls, and recording unresolved differences before detail is added. *(§8b (Island research received))* | data | [#1216], [#1335], [#1336], [#1337] | Ticketed (#1335: island buildings compared with the controls, differences listed in approximations.md) (#1336: placement diff of the island lands against the controls recorded) |
| SPEC-8b-2 | Venetian Islands match the six islands and their crossings, keeping the low fixed spans and the drawbridge profiles distinct. *(§8b (Island research received))* | world | [#1482], [#1483], [#1484], [#1485] | Ticketed |
| SPEC-8b-3 | Fisher Island preserves the ferry gap and the two main marina openings. *(§8b (Island research received))* | world | [#1491] | Ticketed |
| SPEC-8b-4 | Fisher Island building massing is checked against the dated roof and footprint evidence. *(§8b (Island research received))* | data | [#1337], [#1490] | Ticketed |
| SPEC-8b-5 | PortMiami keeps the cruise quay, cargo wharves, bridge decks and tunnel distinct and checks recent terminals and construction sites (AA, G) against dated evidence. *(§8b (Island research received))* | world | [#1309], [#1347], [#1495], [#1496], [#1497] | Ticketed |
| SPEC-8b-6 | Star, Palm, Hibiscus and Watson match their separate access routes, low relief, waterfront form and public landmarks. *(§8b (Island research received))* | world | [#1338], [#1486], [#1487], [#1488], [#1494] | Ticketed |
| SPEC-8b-7 | Virginia Key and Key Biscayne use the terrain, bridge and landmark controls where they overlap the current scope; wider coverage is reference for future scope. *(§8b (Island research received))* | world | [#1310], [#1492], [#1493] | Ticketed |
| SPEC-8b-8 | Any area outside the research coverage keeps the placeholder treatment until source controls exist. *(§8b (Island research received))* | process | [#1216], [#1310], [#1335], [#1420] | Ticketed (#1335: lands outside the research coverage listed in approximations.md) |
| SPEC-8b-9 | Island work keeps county data a cross-check and preserves the owner review gates (no island detail before owner review 1, kit review gates). *(§8b (Island research received))* | process | [#1226], [#1239], every ticket (rules block) | Ticketed + standing rule |
| SPEC-9-1 | Real South Beach is built at 1:1 in the Miami area: nothing from the Deco slice is cut, reordered or compressed (the Isla Larga 'what gets cut' compression does not apply). *(§9 What this supersedes)* | world | [#1222], [#1266] | Ticketed |
| SPEC-9-2 | The Isla Larga gap between the town (z -150) and the Strip (z -1050) is left as is; no Miami work fills it. *(§9 What this supersedes)* | process | [#1207] | Epic decision (no build) |
| SPEC-9-3 | #1184 (rename the Strip's streets to Collins Ave and Pine Tree Dr) is closed so the map has only one Collins Avenue (the real one in Miami). *(§9 What this supersedes)* | process | [#1207] | Owner decision: close [#1184]? |
| SPEC-9-4 | MI2's lazy destruction tables also serve the Strip towers (#1169); #1169 is otherwise unaffected by Miami. *(§9 What this supersedes)* | server | [#1194] | Built (MI2 built, awaiting owner) |
| SPEC-9-5 | The Westshore distant backdrop stays generic Miami-like towers and never reproduces named real towers (real Brickell lives only in Miami). *(§9 What this supersedes)* | world | [#1307] | Ticketed |
| SPEC-9-6 | The miami-map-data brief's remaining asks (OSM-clean footprints, heights) are delivered by MI0. *(§9 What this supersedes)* | data | [#1192] | Built (MI0 merged) |
| SPEC-10-MI0-1 | tools/miami/ builds Overture/OSM footprints, streets and parks for both detail areas, CUSP shoreline and per-footprint LiDAR roof heights (COPC range reads) into assets/miami/ with provenance fields. *(§10 Phases table, MI0)* | data | [#1192] | Built (MI0 merged) |
| SPEC-10-MI0-2 | Landmark table built from the packet CSVs, with appearance kept apart from 2026 status. *(§10 Phases table, MI0)* | data | [#1192] | Built (MI0 merged) |
| SPEC-10-MI0-3 | docs/miami/approximations.md generated as the approximations register. *(§10 Phases table, MI0)* | data | [#1192] | Built (MI0 merged) |
| SPEC-10-MI0-4 | County cross-check report is produced locally only (never shipped); MI0 makes no game change. *(§10 Phases table, MI0)* | rights | [#1192] | Built (MI0 merged) |
| SPEC-10-MI0-5 | MI0 gate: spot-check tests pass on clean data (Clevelander 20.53 m, Breakwater 15.78 m, Miami Tower 184.10/190.5 m, Carlyle, BCC shafts) and the OSM-vs-county footprint match is reported. *(§10 Phases table, MI0)* | test | [#1192] | Built (MI0 merged) |
| SPEC-10-MI1-1 | frame.ts (MIAMI_ORIGIN at world 4500, 4100), Miami sea rectangles and a general union-of-rectangles seaWalls(), with airspace tied to the walls. *(§10 Phases table, MI1)* | world | [#1193] | Built (MI1 merged) |
| SPEC-10-MI1-2 | Every codec audited for narrow integer coordinates so Miami positions encode. *(§10 Phases table, MI1)* | net | [#1193] | Built (MI1 merged) |
| SPEC-10-MI1-3 | Server MiamiZone owned by the Room (activate/dispose, memory harness) and client lazy chunk loaded within MIAMI_RANGE; empty land slabs to stand on. *(§10 Phases table, MI1)* | server | [#1193] | Built (MI1 merged) |
| SPEC-10-MI1-4 | Place ?at=miami. *(§10 Phases table, MI1)* | names | [#1193] | Built (MI1 merged) |
| SPEC-10-MI1-5 | MI1 gate: idle-room memory and tick unchanged; a test shows the zone frees everything. *(§10 Phases table, MI1)* | test | [#1193] | Built (MI1 merged) |
| SPEC-10-MI2-1 | Destruction tables (Deco D0) are built on first approach or first hit in a district and freed when the district empties. *(§10 Phases table, MI2)* | server | [#1194] | Built (MI2 built, awaiting owner) |
| SPEC-10-MI2-2 | Chunk ids are allocated per district (so the 16-bit chunk ids never run out). *(§10 Phases table, MI2)* | net | [#1194] | Built (MI2 built, awaiting owner) |
| SPEC-10-MI2-3 | MI2 gate: rebuilds.test gate (room construction ~120 ms) unchanged and identical chunks whether tables are built lazily or eagerly. *(§10 Phases table, MI2)* | test | [#1194] | Built (MI2 built, awaiting owner) |
| SPEC-10-MI3-1 | Land from CUSP with beach grade and dunes on South Beach. *(§10 Phases table, MI3)* | world | [#1218] | Ticketed |
| SPEC-10-MI3-2 | Quays, Miami River, Brickell Key and Watson Island land (Watson a CUSP placeholder until island data lands). *(§10 Phases table, MI3)* | world | [#1219], [#1224] | Ticketed |
| SPEC-10-MI3-3 | Seabed for the Miami area (bay flats, Atlantic shelf, channel, deeper river). *(§10 Phases table, MI3)* | world | [#1193], [#1219], [#1344] | Ticketed |
| SPEC-10-MI3-4 | Streets and sidewalks driveable in both detail areas. *(§10 Phases table, MI3)* | world | [#1220], [#1221] | Ticketed |
| SPEC-10-MI3-5 | Lummus Park lawn and Beachwalk in the blockout. *(§10 Phases table, MI3)* | world | [#1220] | Ticketed |
| SPEC-10-MI3-6 | Every building as plain solid massing at its height (never scaled). *(§10 Phases table, MI3)* | world | [#1222], [#1223] | Ticketed |
| SPEC-10-MI3-7 | Miami map tile and POIs. *(§10 Phases table, MI3)* | world | [#1225] | Ticketed |
| SPEC-10-MI3-8 | Spot checks run in game and the four comparison views (Ocean Drive, Lummus Park, Miami River, Biscayne Bay) are produced beside reference photos. *(§10 Phases table, MI3)* | test | [#1222], [#1223], [#1225] | Ticketed |
| SPEC-10-MI3-P1 | ?at=ocean-drive added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-P2 | ?at=lummus-park added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-P3 | ?at=miami-river added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-P4 | ?at=brickell-key added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-P5 | ?at=bay-skyline added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-P6 | ?at=brickell-ave added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-P7 | ?at=south-beach added to PLACES and drops the player at the spot. *(§10 Phases table, MI3 places)* | names | [#1225] | Ticketed |
| SPEC-10-MI3-9 | MI3 gate: owner review 1 (scale and placement) approved before anything is dressed. *(§10 Phases table, MI3)* | process | [#1226] | Ticketed |
| SPEC-10-MI4-1 | MacArthur Causeway: paired high carriageways from the LiDAR profile, 752/748 m structures, repeated thin piers, lamps. *(§10 Phases table, MI4)* | world | [#1227] | Built (F2 #1570, PR awaiting the owner) |
| SPEC-10-MI4-2 | South Miami Avenue bridge pair. *(§10 Phases table, MI4)* | world | [#1228] | Ticketed |
| SPEC-10-MI4-3 | Brickell Avenue drawbridge on the existing drawbridge system. *(§10 Phases table, MI4)* | world | [#1229] | Ticketed |
| SPEC-10-MI4-4 | Brickell Key Drive bridge. *(§10 Phases table, MI4)* | world | [#1230] | Ticketed |
| SPEC-10-MI4-5 | Venetian and Rickenbacker causeway stubs. *(§10 Phases table, MI4)* | world | [#1231] | Built (F2 #1570, PR awaiting the owner) |
| SPEC-10-MI4-6 | I-395/I-95 viaducts as solid scenery at the edge. *(§10 Phases table, MI4)* | world | [#1233] | Ticketed |
| SPEC-10-MI4-7 | Place ?at=macarthur. *(§10 Phases table, MI4)* | names | [#1227] | Built (F2 #1570, PR awaiting the owner) |
| SPEC-10-MI4-8 | MI4 gate: every bridge deck within 0.3 m of the LiDAR samples (test). *(§10 Phases table, MI4)* | test | [#1227], [#1228], [#1229], [#1230] | Ticketed |
| SPEC-10-MI5-1 | New Deco kit pieces and materials built from the Deco spec list. *(§10 Phases table, MI5)* | visual | [#1234] | Ticketed |
| SPEC-10-MI5-2 | Four hero hotels first, one subagent each: the Brooklyner (Clevelander), the Breakwaiter (Breakwater), the Coloni (Colony), the Cardoza (Cardozo); Casa Casualina moves to MI6. *(§10 Phases table, MI5)* | visual | [#1235], [#1236], [#1237], [#1238], [#1251] | Ticketed |
| SPEC-10-MI5-3 | Places ?at=brooklyner and ?at=breakwaiter. *(§10 Phases table, MI5 places)* | names | [#1235], [#1236] | Ticketed |
| SPEC-10-MI5-4 | MI5 gate: owner review 2. *(§10 Phases table, MI5)* | process | [#1239] | Ticketed |
| SPEC-10-MI6-1 | The rest of the iconic list (Ocean Drive 1-21, Collins hotels Tiffeny to Rally) plus packet landmarks the Deco list lacks (Kent, Essex House...), one subagent per landmark. *(§10 Phases table, MI6)* | visual | [#1240], [#1241], [#1242], [#1243], [#1244], [#1245], [#1246], [#1247], [#1248], [#1249], [#1250], [#1251], [#1252], [#1253], [#1254], [#1255], [#1256], [#1257], [#1258], [#1259], [#1260], [#1261], [#1262], [#1263], [#1264], [#1425], [#1426], [#1427], [#1428] | Ticketed |
| SPEC-10-MI6-2 | Ocean Drive nightlife fronts (Mangle's, the Palais). *(§10 Phases table, MI6)* | visual | [#1265] | Ticketed |
| SPEC-10-MI6-3 | Places ?at=delano and ?at=ocean-drive-night (used with &time=22). *(§10 Phases table, MI6 places)* | names | [#1266] | Ticketed |
| SPEC-10-MI6-4 | MI6 gate: every landmark in real order along its street (test). *(§10 Phases table, MI6)* | test | [#1266] | Ticketed |
| SPEC-10-MI7-1 | Kit facades on every other (non-landmark) South Beach footprint. *(§10 Phases table, MI7)* | visual | [#1267], [#1268], [#1269], [#1348], [#1349], [#1350], [#1351], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384] | Ticketed |
| SPEC-10-MI7-2 | Washington Avenue street and its heroes (Wolfsonia, diner, post office, police HQ). *(§10 Phases table, MI7)* | visual | [#1270], [#1271], [#1272], [#1273], [#1443] | Ticketed |
| SPEC-10-MI7-3 | Española Way as a pedestrian lane. *(§10 Phases table, MI7)* | world | [#1274] | Ticketed |
| SPEC-10-MI7-4 | Lincoln Road mall. *(§10 Phases table, MI7)* | world | [#1275], [#1437], [#1438] | Ticketed |
| SPEC-10-MI7-5 | Flamingo Park. *(§10 Phases table, MI7)* | world | [#1276], [#1439] | Ticketed |
| SPEC-10-MI7-6 | Lummus palms, cafés and lifeguard towers of our own design. *(§10 Phases table, MI7)* | visual | [#1277], [#1446], [#1447], [#1449] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) |
| SPEC-10-MI7-7 | Neon (emissive only) and parking in the South Beach fabric. *(§10 Phases table, MI7)* | visual | [#1276], [#1353], [#1356], [#1444], [#1502] | Ticketed |
| SPEC-10-MI7-8 | Places ?at=espanola-way, ?at=lincoln-road, ?at=washington-ave. *(§10 Phases table, MI7 places)* | names | [#1270], [#1274], [#1275] | Ticketed |
| SPEC-10-MI7-9 | MI7 gate: Low under 800k triangles and 270 draws at the new perf positions. *(§10 Phases table, MI7)* | perf | [#1278] | Ticketed |
| SPEC-10-MI8-1 | Tower kit grown to street detail. *(§10 Phases table, MI8)* | visual | [#1279], [#1385], [#1422], [#1423], [#1424] | Ticketed |
| SPEC-10-MI8-2 | Miami Tower hero: setback tiers and programmable night lighting. *(§10 Phases table, MI8)* | visual | [#1280], [#1423] | Ticketed |
| SPEC-10-MI8-3 | Southeast Financial Center, Four Seasons and Panorama heroes. *(§10 Phases table, MI8)* | visual | [#1281], [#1282], [#1283] | Ticketed |
| SPEC-10-MI8-4 | Brickell City Centre: three shafts, low retail ribbon, canopy. *(§10 Phases table, MI8)* | visual | [#1284] | Ticketed |
| SPEC-10-MI8-5 | Icon Brickell trio, one subagent each. *(§10 Phases table, MI8)* | visual | [#1285] | Ticketed |
| SPEC-10-MI8-6 | Places ?at=miami-tower and ?at=brickell-city-centre. *(§10 Phases table, MI8 places)* | names | [#1280], [#1284] | Ticketed |
| SPEC-10-MI8-7 | MI8 gate: owner review 3. *(§10 Phases table, MI8)* | process | [#1286] | Ticketed |
| SPEC-10-MI9-1 | Completed: Waldorf Astoria (nine offset reflective cubes, finished cap), Cipriani (cascading glass, stepped crown), Baccarat (curved river-mouth shaft on low podium). *(§10 Phases table, MI9)* | visual | [#1288], [#1289], [#1290] | Ticketed |
| SPEC-10-MI9-2 | Under construction: Okan (late stage, open upper slabs, crane, no tulip crown), 1428 Brickell (October 2026 stage, two outboard cranes, east vs west faces), Mercedes-Benz Places (crane site, partial orthogonal volumes). *(§10 Phases table, MI9)* | visual | [#1287], [#1291], [#1292], [#1293], [#1454], [#1455] | Ticketed |
| SPEC-10-MI9-3 | Place ?at=crane-sites; gate: one view showing all three crane sites with cranes and open floors. *(§10 Phases table, MI9)* | test | [#1294] | Ticketed |
| SPEC-10-MI10-1 | Remaining towers ≥150 m as generic-plus-override. *(§10 Phases table, MI10)* | visual | [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463] | Ticketed |
| SPEC-10-MI10-2 | All other Brickell/Downtown footprints dressed. *(§10 Phases table, MI10)* | visual | [#1296], [#1297], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415] | Ticketed |
| SPEC-10-MI10-3 | Riverwalk, quays and Brickell Key. *(§10 Phases table, MI10)* | world | [#1298], [#1465], [#1466], [#1467] | Ticketed |
| SPEC-10-MI10-4 | Bayfront Park and the Freedom Tower (real public name). *(§10 Phases table, MI10)* | visual | [#1299], [#1468], [#1469] | Ticketed |
| SPEC-10-MI10-5 | Metromover and Metrorail guideways and stations as static structures. *(§10 Phases table, MI10)* | world | [#1300], [#1470], [#1471], [#1472], [#1473] | Ticketed |
| SPEC-10-MI10-6 | Places ?at=downtown and ?at=freedom-tower. *(§10 Phases table, MI10 places)* | names | [#1297], [#1299] | Ticketed |
| SPEC-10-MI10-7 | MI10 gate: Low budgets at Brickell street positions. *(§10 Phases table, MI10)* | perf | [#1301] | Ticketed |
| SPEC-10-MI11-1 | Miami skyline proxy seen from the main map. *(§10 Phases table, MI11)* | visual | [#1306] | Ticketed |
| SPEC-10-MI11-2 | Backdrop lands (Mid-Beach, Little Havana, Edgewater), PortMiami, Fisher, Virginia Key, cruise ships. *(§10 Phases table, MI11)* | world | [#1307], [#1309], [#1310], [#1416], [#1417], [#1418], [#1419], [#1420], [#1421], [#1495], [#1496], [#1497], [#1498], [#1499] | Ticketed |
| SPEC-10-MI11-3 | The main map's proxy seen from Miami, and the night skyline. *(§10 Phases table, MI11)* | visual | [#1308] | Ticketed |
| SPEC-10-MI11-4 | Place ?at=bay-night; gate: spawn Low triangles unchanged within the matching cut. *(§10 Phases table, MI11)* | perf | [#1306] | Ticketed |
| SPEC-10-MI12-1 | Lobby 'Start in Miami'. *(§10 Phases table, MI12)* | gameplay | [#1311] | Ticketed |
| SPEC-10-MI12-2 | Players who die in Miami respawn in Miami. *(§10 Phases table, MI12)* | gameplay | [#1312] | Ticketed |
| SPEC-10-MI12-3 | Ferries both ways with a phone button; place ?at=miami-ferry. *(§10 Phases table, MI12)* | gameplay | [#1313], [#1508], [#1509] | Ticketed |
| SPEC-10-MI12-4 | Traffic, pedestrians (island rule: walkers within 450 m of a player), police, parked cars inside the zone. *(§10 Phases table, MI12)* | server | [#1314], [#1501], [#1502], [#1504], [#1505] | Ticketed |
| SPEC-10-MI12-5 | Marinas and boats inside the zone. *(§10 Phases table, MI12)* | world | [#1315], [#1510], [#1511], [#1512] | Ticketed |
| SPEC-10-MI12-6 | MI12 gate: tick within the 2 ms gate with the zone active. *(§10 Phases table, MI12)* | perf | [#1314], [#1501], [#1504] | Ticketed |
| SPEC-10-MI13-1 | Deco D5 content in Miami: four enterable clubs, Brooklyner pool deck party, café seating, drunk people, instanced crowd tier, anchored crowds. *(§10 Phases table, MI13)* | gameplay | [#1316], [#1317], [#1318], [#1319], [#1320], [#1321], [#1322], [#1517], [#1518] | Ticketed |
| SPEC-10-MI13-2 | Places ?at=club-m3 (parody name) and ?at=brooklyner-pool. *(§10 Phases table, MI13 places)* | names | [#1317], [#1320] | Ticketed |
| SPEC-10-MI13-3 | MI13 gate: crowd tier within Low draws. *(§10 Phases table, MI13)* | perf | [#1321], [#1517] | Ticketed |
| SPEC-10-MI14-1 | Volleyball, muscle beach, sunbathers and banner plane (Deco D6). *(§10 Phases table, MI14)* | gameplay | [#1324], [#1532], [#1533], [#1534] | Ticketed |
| SPEC-10-MI14-2 | Destructible heroes switched on (needs MI2). *(§10 Phases table, MI14)* | server | [#1325], [#1535], [#1536], [#1537] | Ticketed |
| SPEC-10-MI14-3 | Every Miami perf position in the perf check. *(§10 Phases table, MI14)* | perf | [#1326] | Ticketed |
| SPEC-10-MI14-4 | A realism pass hunting ugliness. *(§10 Phases table, MI14)* | process | [#1327], [#1542], [#1543], [#1544], [#1545], [#1546], [#1547], [#1548], [#1549] | Ticketed |
| SPEC-10-MI14-5 | MI14 gate: full suite green. *(§10 Phases table, MI14)* | test | [#1326] | Ticketed |
| SPEC-10-ORDER | Phase order MI0 → MI1 → MI3 (MI2 alongside) → review 1 → MI4, MI5 → review 2 → MI6, MI7, MI8 → review 3 → MI9, MI10 → MI11, MI12 → MI13, MI14, enforced by ticket dependencies. *(§10 Order)* | process | [#1207], [#1226], [#1239], [#1286] | Ticketed |
| SPEC-10-PLACES | Each phase adds its ?at= places to PLACES in shared/world/places.ts in the phase that makes them worth visiting; every Miami ticket's link resolves (test). *(§10 Phases)* | names | [#1515], every ticket (rules block) | Ticketed + standing rule |
| SPEC-10b-1 | Backdrop edges (Mid-Beach, Little Havana, Edgewater) are built in MI11, not MI1. *(§10 MI1 as built)* | world | [#1307] | Ticketed |
| SPEC-10b-2 | Zone reach is measured to Miami's land (miamiDistance), not its sea, so the airport doesn't keep the zone awake. *(§10 MI1 as built)* | server | [#1193] | Built (MI1 merged) |
| SPEC-10b-3 | Lands with a zone are skipped by every city-wide system (ground zones, core streets, map bake/labels, grass tufts) and a test checks every city-derived output is unchanged; physics builds them only through buildZone/freeZone. *(§10 MI1 as built)* | test | [#1193] | Built (MI1 merged) |
| SPEC-10b-4 | Low draws its far sea past Miami only inside the lazy miami-view chunk so Low's city counts are unchanged. *(§10 MI1 as built)* | perf | [#1193] | Built (MI1 merged) |
| SPEC-10b-5 | Biscayne Bay's 3 m flats, Atlantic shelf and channel fall in bank.ts are approximate and listed in the register until real bathymetry replaces them. *(§10 MI1 as built)* | data | [#1193], [#1344] | Ticketed |
| SPEC-10b-6 | Still to do after MI1: map tile (MI3), respawn in Miami (MI12), lobby choice (MI12). *(§10 MI1 as built)* | process | [#1225], [#1311], [#1312] | Ticketed |
| SPEC-10b-7 | Measured with perf:miami: idle-room heap +0.1-0.3 MB with Miami's lands, tick unchanged; awake zone 51 colliders, all freed. *(§10 MI1 as built)* | perf | [#1193] | Built (MI1 merged) |
| SPEC-10b-8 | Island research intake (section 8b): placeholders stay until clean-source data is checked against the supplement. *(§10 MI1 as built)* | data | [#1224], [#1302], [#1303], [#1304], [#1305], [#1309], [#1310] | Ticketed |
| SPEC-11-1 | Descriptive branch names (miami-data-pipeline, miami-blockout...); PR body with the attribution header. *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-2 | Miami build PRs are not merged without the owner's word. *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-3 | Label full-ci when the phase touches netcode, a perf spec or the tick's hot path. *(§11 Process)* | process | [#1278], [#1301], [#1311], [#1312], [#1313], [#1314], [#1326], [#1360], [#1479], [#1501], [#1504], [#1505], [#1507], [#1509], [#1553] | Ticketed |
| SPEC-11-4 | One fresh subagent per landmark or ticket; the phase agent integrates and checks. *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-5 | First landmarks go to the owner for review (reviews 1-3) before the rest of the phase's kind is built. *(§11 Process)* | process | [#1226], [#1239], [#1286], [#1364] | Ticketed |
| SPEC-11-6 | Screenshots in the real game before done: Low and Medium, day and &time=22, saved to /mnt/project-files/miami-island/<phase>/; unit tests alone don't count; cloud headless browsers only, never the owner's computer. *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-7 | Hunt for and fix ugliness without being asked, in every phase. *(§11 Process)* | process | [#1327], [#1542], [#1543], [#1544], [#1545], [#1546], [#1547], [#1548], [#1549] | Ticketed |
| SPEC-11-8 | Comparison views for every hero: in-game view beside the reference photo (linked, not committed) from the same spot as the photo where possible. *(§11 Process)* | process | [#1235], [#1236], [#1237], [#1238], [#1240], [#1241], [#1242], [#1243], [#1244], [#1245], [#1246], [#1247], [#1248], [#1249], [#1250], [#1251], [#1252], [#1253], [#1254], [#1255], [#1256], [#1257], [#1258], [#1259], [#1260], [#1261], [#1262], [#1263], [#1264], [#1270], [#1271], [#1272], [#1273], [#1280], [#1281], [#1282], [#1283], [#1284], [#1285], [#1288], [#1289], [#1290], [#1291], [#1292], [#1293], [#1425], [#1426], [#1427], [#1428] | Ticketed |
| SPEC-11-9 | Every report includes https://goytheftauto.live/?at=<place> (local URL with the same flag before merge). *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-10 | WIP pushed about every 30 minutes; handoff comment on the phase issue at each milestone (done, next, traps, how to resume). *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-11 | Budgets are never raised; lazy-load and compress instead. *(§11 Process)* | perf | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-12 | Every phase measures Low triangles and draws at its new perf positions, Medium first download, and server tick and memory with the zone active and idle. *(§11 Process)* | perf | [#1278], [#1301], [#1326], [#1361], [#1507] | Ticketed |
| SPEC-11-13 | End-of-phase report shape: what was built, what was checked (spot checks, budgets, screenshots), what was approximated, with the approximations register updated. *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-14 | Subagent split: MI0 three parallel (footprints, LiDAR, landmark table); MI3 one per detail area; MI5/6/8/9 one per landmark, at most 3-4 at a time; MI7/MI10 one per block group. *(§11 Process)* | process | [#1192], [#1218], [#1219], [#1222], [#1223] | Ticketed |
| SPEC-11-15 | Every phase: one fresh review subagent (code and screenshots, not the author's conclusions) before asking the owner. *(§11 Process)* | process | [#1226], [#1239], [#1286], [#1327], [#1364], [#1542], [#1543], [#1544], [#1545], [#1546], [#1547], [#1548], [#1549] | Ticketed |
| SPEC-11-16 | Subagents are not used for small edits, for anything touching the same file as another running subagent, or for checks the integrator can run in a couple of commands. *(§11 Process)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-11-17 | Vitest for shared data: spot checks, landmark order, footprints within 0.5 m of source and never scaled, appearance/status separation, roads reachable, every street end valid. *(§11 Process)* | test | [#1192], [#1220], [#1221], [#1222], [#1223], [#1266], [#1288], [#1289], [#1290], [#1291], [#1292], [#1293], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1416], [#1417], [#1418], [#1419], [#1420] | Ticketed |
| SPEC-11-18 | Server tests for the zone lifecycle and the room construction gate. *(§11 Process)* | test | [#1193], [#1194] | Built (MI1 merged, MI2 built, awaiting owner) |
| SPEC-11-19 | Playwright with real clients for the ferry. *(§11 Process)* | test | [#1313], [#1509] | Ticketed |
| SPEC-11-20 | Playwright test of Miami zone activation with two clients. *(§11 Process)* | test | [#1311], [#1559] | Ticketed |
| SPEC-12-1 | Server memory: lazy zone; fallback of one active zone per process (or per-district sub-zones) if two awake rooms don't fit 512 MB. *(§12 Risks)* | server | [#1193], [#1507] | Ticketed |
| SPEC-12-2 | Brickell draws: per-district merged far massing, shader windows, strict distance tiers; Low may show far towers as massing only. *(§12 Risks)* | perf | [#1357], [#1424] | Ticketed |
| SPEC-12-3 | LiDAR pipeline fallback: OSM/published/estimates, all flagged in the register. *(§12 Risks)* | data | [#1192] | Built (MI0 merged) |
| SPEC-12-4 | New towers missing from Overture/OSM: shaft centres from LiDAR roof samples and CVU points, listed in the register. *(§12 Risks)* | data | [#1223], [#1284], [#1285], [#1295], [#1411], [#1456], [#1457], [#1459], [#1461], [#1462] | Ticketed |
| SPEC-12-5 | Destruction gate: MI2 first; heroes built solid if it doesn't fit and switched on later. *(§12 Risks)* | server | [#1194], [#1325] | Ticketed |
| SPEC-12-6 | Pilot (MI0, MI1, MI3) gives a true-scale walkable Miami for the first review; each later phase stands on its own. *(§12 Risks)* | process | [#1226] | Ticketed |
| SPEC-12-7 | Parody names for all brands; real names only for public places. *(§12 Risks)* | names | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-13-1 | Location: Ocean Drive and 5th at world (4500, 4100), about 1.7 km of sea from Isla Larga. *(§13 Owner decisions)* | world | [#1193] | Built (MI1 merged) |
| SPEC-13-2 | Travel: no road link; lobby spawn choice, ferries (fast travel), boats or aircraft. *(§13 Owner decisions)* | gameplay | [#1311], [#1313], [#1509] | Ticketed |
| SPEC-13-3 | Isla Larga's Deco gap left; close #1184. *(§13 Owner decisions)* | process | [#1207] | Owner decision: close [#1184]? |
| SPEC-13-4 | Names: real public names, parody brands (Deco spec table carried over). *(§13 Owner decisions)* | names | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-13-5 | Shipping data: Overture/OSM footprints and streets, NOAA LiDAR heights and CUSP shoreline; county data only as an offline cross-check unless the county grants permission. *(§13 Owner decisions)* | rights | [#1192], every ticket (rules block) | Built (MI0 merged) |
| SPEC-13-6 | Destruction: Ocean Drive/Collins hotels, clubs and Washington heroes destructible (after MI2); towers and kit fabric solid. *(§13 Owner decisions)* | server | [#1279], [#1325], [#1348], [#1535], [#1536], [#1537] | Ticketed |
| SPEC-13-7 | The research packet stays on its pinned commit, not merged into main. *(§13 Owner decisions)* | data | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-13-8 | Merges: Miami build PRs wait for the owner; docs-only PRs merge on CI with [skip render]. *(§13 Owner decisions)* | process | every ticket (rules block) | Standing rule (every ticket) |
| SPEC-14-1 | Handoff comments go on the phase issue. *(§14 Issues)* | process | every ticket (rules block) | Standing rule (every ticket) |
| DATA-AT-miami | `?at=miami` is in `PLACES` and drops you on Ocean Drive and 5th (MI1; already in shared/world/places.ts). *(§10 phase table)* | data | [#1193], [#1515] | Ticketed |
| DATA-AT-ocean-drive | `?at=ocean-drive` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-lummus-park | `?at=lummus-park` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-miami-river | `?at=miami-river` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-brickell-key | `?at=brickell-key` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-bay-skyline | `?at=bay-skyline` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-brickell-ave | `?at=brickell-ave` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-south-beach | `?at=south-beach` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI3. *(§10 phase table)* | data | [#1225], [#1515] | Ticketed |
| DATA-AT-macarthur | `?at=macarthur` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI4. *(§10 phase table)* | data | [#1227], [#1515] | Built (F2 #1570, PR awaiting the owner) |
| DATA-AT-brooklyner | `?at=brooklyner` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI5. *(§10 phase table)* | data | [#1235], [#1515] | Ticketed |
| DATA-AT-breakwaiter | `?at=breakwaiter` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI5. *(§10 phase table)* | data | [#1236], [#1515] | Ticketed |
| DATA-AT-delano | `?at=delano` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI6. *(§10 phase table)* | data | [#1263], [#1266], [#1515] | Ticketed |
| DATA-AT-ocean-drive-night | `?at=ocean-drive-night` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI6. *(§10 phase table)* | data | [#1265], [#1266], [#1515] | Ticketed |
| DATA-AT-espanola-way | `?at=espanola-way` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI7. *(§10 phase table)* | data | [#1274], [#1515] | Ticketed |
| DATA-AT-lincoln-road | `?at=lincoln-road` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI7. *(§10 phase table)* | data | [#1275], [#1515] | Ticketed |
| DATA-AT-washington-ave | `?at=washington-ave` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI7. *(§10 phase table)* | data | [#1270], [#1272], [#1443], [#1515] | Ticketed |
| DATA-AT-miami-tower | `?at=miami-tower` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI8. *(§10 phase table)* | data | [#1280], [#1515] | Ticketed |
| DATA-AT-brickell-city-centre | `?at=brickell-city-centre` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI8. *(§10 phase table)* | data | [#1284], [#1515] | Ticketed |
| DATA-AT-crane-sites | `?at=crane-sites` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI9. *(§10 phase table)* | data | [#1294], [#1515] | Ticketed |
| DATA-AT-downtown | `?at=downtown` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI10. *(§10 phase table)* | data | [#1297], [#1515] | Ticketed |
| DATA-AT-freedom-tower | `?at=freedom-tower` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI10. *(§10 phase table)* | data | [#1299], [#1469], [#1515] | Ticketed |
| DATA-AT-bay-night | `?at=bay-night` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI11. *(§10 phase table)* | data | [#1306], [#1515] | Ticketed |
| DATA-AT-miami-ferry | `?at=miami-ferry` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI12. *(§10 phase table)* | data | [#1313], [#1508], [#1515] | Ticketed |
| DATA-AT-club-m3 | `?at=club-m3` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI13. *(§10 phase table)* | data | [#1317], [#1515] | Ticketed |
| DATA-AT-brooklyner-pool | `?at=brooklyner-pool` is in `PLACES` (shared/world/places.ts) and drops a fresh character at its spot, added in MI13. *(§10 phase table)* | data | [#1320], [#1515] | Ticketed |

## `docs/PLAN.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DECO-1 | Buildings seen from the street are hand-built close lookalikes of the real Ocean Drive, Collins and Washington buildings (renamed); procedural generation only for filler you don't look at. *(§Slice 3 Deco District, intro)* | visual | [#1235], [#1236], [#1237], [#1238], [#1240], [#1241], [#1242], [#1243], [#1244], [#1245], [#1246], [#1247], [#1248], [#1249], [#1250], [#1251], [#1257], [#1270] | Ticketed |
| DECO-2 | Facade reference comes from photos (Wikimedia Commons, Mapillary) as reference only, never as textures; Google Maps, Street View, Earth and Photorealistic 3D Tiles are never used. *(§Slice 3 Deco District, Blueprint)* | rights | every ticket (rules block) | Standing rule (every ticket) |
| DECO-3 | Buildings are never scaled: every iconic building keeps its true footprint, height and order. *(§Slice 3 Deco District, Blueprint)* | world | [#1222], [#1266], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1416], [#1417], [#1418], [#1419], [#1420] | Ticketed |
| DECO-4 | Street names are the real ones (Ocean Drive, Collins Avenue, Washington Avenue, Española Way, Lincoln Road, numbered streets); only buildings get parody names. *(§Slice 3 Deco District, Blueprint)* | names | [#1441], [#1514] | Ticketed |
| DECO-5 | ODbL credit '© OpenStreetMap contributors' in CREDITS.md and the in-game credits; extracted data keeps an ODbL notice. *(§Slice 3 Deco District, Blueprint)* | rights | [#1192] | Built (MI0 merged) |
| DECO-OD1 | Ocean Drive #1: Park Central (640) built as 'Park Centrale' at true footprint and height, reading as: 7 storeys, grey with violet trim, central fin. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1240] | Ticketed |
| DECO-OD2 | Ocean Drive #2: Majestic (660) built as 'The Majestique' at true footprint and height, reading as: central tower with a stepped fin and neon name. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1241] | Ticketed |
| DECO-OD3 | Ocean Drive #3: Avalon (700) built as 'The Avalone' at true footprint and height, reading as: Streamline corner, horizontal bands, rooftop name sign. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1242] | Ticketed |
| DECO-OD4 | Ocean Drive #4: Beacon (720) built as 'The Deacon' at true footprint and height, reading as: pastel bands, porch café. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1243] | Ticketed |
| DECO-OD5 | Ocean Drive #5: Colony (736) built as 'The Coloni' at true footprint and height, reading as: white, blue neon vertical blade and canopy. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1237] | Ticketed |
| DECO-OD6 | Ocean Drive #6: News Café (800, ground floor) built as 'Views Café' at true footprint and height, reading as: the sidewalk café itself, tables under umbrellas. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1244] | Ticketed |
| DECO-OD7 | Ocean Drive #7: Pelican (826) built as 'The Pelicano' at true footprint and height, reading as: small, quirky, café on the porch. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1245] | Ticketed |
| DECO-OD8 | Ocean Drive #8: Waldorf Towers (860) built as 'Wallsdorf Towers' at true footprint and height, reading as: round corner tower with the lighthouse-like lantern. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1246] | Ticketed |
| DECO-OD9 | Ocean Drive #9: Mango's Tropical Café (900) built as 'Mangle's Tropical Café' at true footprint and height, reading as: tropical yellow and green, open front, dancers on the bar. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1247], [#1265] | Ticketed |
| DECO-OD10 | Ocean Drive #10: Breakwater (940) built as 'The Breakwaiter' at true footprint and height, reading as: symmetrical, tall central neon fin with the name, blue and yellow. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1236] | Ticketed |
| DECO-OD11 | Ocean Drive #11: Edison (960) built as 'The Addison' at true footprint and height, reading as: Mediterranean Revival, arcaded porch. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1248] | Ticketed |
| DECO-OD12 | Ocean Drive #12: Art Deco Welcome Center (1001, park side) built as 'Deco Welcome Center' at true footprint and height, reading as: Streamline pavilion in the park. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1249] | Ticketed |
| DECO-OD13 | Ocean Drive #13: Clevelander (1020) built as 'The Brooklyner' at true footprint and height, reading as: pool-bar hotel: street-level pool deck, bar, DJ, glass-block bar front. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1235] | Ticketed |
| DECO-OD14 | Ocean Drive #14: Congress (1052) built as 'The Congrats' at true footprint and height, reading as: long three-storey front with eyebrow bands. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1250] | Ticketed |
| DECO-OD15 | Ocean Drive #15: Casa Casuarina / Versace Mansion (1116) built as 'Casa Casualina' at true footprint and height, reading as: walled Mediterranean villa, courtyard, photo steps (bespoke mesh with solid collision allowed). *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1251] | Ticketed |
| DECO-OD16 | Ocean Drive #16: Victor (1144) built as 'Hotel Vector' at true footprint and height, reading as: Deco tower behind a porch café. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1252] | Ticketed |
| DECO-OD17 | Ocean Drive #17: Tides (1220) built as 'The Tydes' at true footprint and height, reading as: 10 storeys of keystone, porthole windows, tallest on the drive. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1253] | Ticketed |
| DECO-OD18 | Ocean Drive #18: Leslie (1244) built as 'The Lesley' at true footprint and height, reading as: yellow, white eyebrows in three bands. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1254] | Ticketed |
| DECO-OD19 | Ocean Drive #19: Carlyle (1250) built as 'The Carlysle' at true footprint and height, reading as: three bays, stacked eyebrows, triple fins, stepped crown. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1255] | Ticketed |
| DECO-OD20 | Ocean Drive #20: Cardozo (1300) built as 'The Cardoza' at true footprint and height, reading as: Streamline Moderne, rounded corners, wraparound eyebrows. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1238] | Ticketed |
| DECO-OD21 | Ocean Drive #21: Winter Haven (1400) built as 'Winter Heaven' at true footprint and height, reading as: corner hotel at the north end with a tall neon fin. *(§Slice 3 Deco District, Iconic buildings, Ocean Drive)* | visual | [#1256] | Ticketed |
| DECO-CO1 | Collins Avenue: Tiffany / The Hotel (801) built as 'The Tiffeny', reading as: the spire with the neon name. *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1257] | Ticketed |
| DECO-CO2 | Collins Avenue: Essex House (1001) built as 'Essix House', reading as: porthole corner, neon spire. *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1258] | Ticketed |
| DECO-CO3 | Collins Avenue: Marlin (1200) built as 'The Marlon', reading as: Deco hotel. *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1259] | Ticketed |
| DECO-CO4 | Collins Avenue: The Webster (1220) built as 'The Wobster', reading as: the deco store. *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1260] | Ticketed |
| DECO-CO5 | Collins Avenue: National (1677) built as 'The Nationale', reading as: dome tower and the long pool. *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1262] | Ticketed |
| DECO-CO6 | Collins Avenue: Delano (1685) built as 'The Delayno', reading as: white stepped finned tower. *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1263] | Ticketed |
| DECO-CO7 | Collins Avenue: Raleigh (1775) built as 'The Rally', reading as: the famous curved pool (bespoke mesh allowed). *(§Slice 3 Deco District, Iconic buildings, Collins Avenue)* | visual | [#1264] | Ticketed |
| DECO-WA1 | The Wolfsonian (1001 Washington) as 'The Wolfsonia': Mediterranean tower with the ornate portal. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1270] | Ticketed |
| DECO-WA2 | The 11th Street Diner as 'Eleventh Hour Diner': the steel railcar diner. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1271] | Ticketed |
| DECO-WA3 | Police headquarters (1100 Washington), real public name. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1273] | Ticketed |
| DECO-WA4 | Post office (1300 Washington), Streamline rotunda, real public name. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1272] | Ticketed |
| DECO-WA5 | M2 in the old Mansion theatre (1235 Washington) as 'M3': exterior facade (old theatre front, queue, bouncer door) as a hand-built destructible landmark. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1552] | Ticketed |
| DECO-WA6 | Twist (1057 Washington) as 'Twirl': exterior facade as a hand-built destructible landmark. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1552] | Ticketed |
| DECO-WA7 | Española Way: the pink Mediterranean lane with string lights, with Kill Your Idle and Lost Weakend frontages. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1274] | Ticketed |
| DECO-WA8 | Lincoln Road pedestrian mall with the Colony Theatre as 'Colonie Theatre'. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1275], [#1437] | Ticketed |
| DECO-WA9 | Ocean Rescue headquarters (Streamline, at 10th Street) on the beach as the beach rescue HQ. *(§Slice 3 Deco District, Iconic buildings, Washington Avenue and beyond)* | visual | [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) |
| DECO-WA10 | The real lifeguard towers are copyrighted artworks, so none is copied. **Amended by the owner 2026-12-11:** all ten stations reuse one existing stand model, each in its own bright colour scheme (no per-station design). *(§Slice 3 Deco District, Iconic buildings; owner reuse rule)* | rights | [#1277], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) |
| DECO-WA11 | Lincoln Road is pedestrian from the bayside to Washington then a street to Collins, with shade canopies, fountains, shops and restaurant tables down the middle; Española Way is pedestrian-only (cars blocked). *(§Slice 3 Deco District, Layout)* | world | [#1274], [#1275], [#1437], [#1438] | Ticketed |
| DECO-WA12 | Lummus Park: rows of palms, lawn, wavy paved beachwalk, kiosks and restrooms. *(§Slice 3 Deco District, Layout)* | visual | [#1446] | Ticketed |
| DECO-WA13 | Café terraces in front of every Ocean Drive hotel: tables, umbrellas and hostess stands on the pavement. *(§Slice 3 Deco District, Layout)* | visual | [#1449] | Ticketed |
| DECO-HB1 | Each iconic building is a hand-written facade record in shared data from its OSM footprint and photos: massing (main block, towers, setbacks, rounded corners), bays storey by storey, each eyebrow/porthole/fin/glass-block/keystone/sign placed, real colours and parody sign text; no hashes, no random styles. *(§Slice 3 Deco District, What hand-built means)* | data | [#1235], [#1236], [#1237], [#1238], [#1240], [#1241], [#1242], [#1243], [#1244], [#1245], [#1246], [#1247], [#1248], [#1249], [#1250], [#1251], [#1252], [#1253], [#1254], [#1255], [#1256], [#1257], [#1258], [#1259], [#1260], [#1261], [#1262], [#1263], [#1264], [#1270], [#1271], [#1272], [#1273], [#1425], [#1426], [#1427], [#1428] | Ticketed |
| DECO-HB2 | The kit assembles each record from Deco pieces so destruction still cuts the building along its fracture() chunks. *(§Slice 3 Deco District, What hand-built means)* | server | [#1234], [#1235], [#1236], [#1237], [#1238], [#1240], [#1241], [#1242], [#1243], [#1244], [#1245], [#1246], [#1247], [#1248], [#1249], [#1250] | Ticketed |
| DECO-K1 | Deco kit piece: eyebrow ledge, straight, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K2 | Deco kit piece: eyebrow ledge, wraparound, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K3 | Deco kit piece: porthole, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K4 | Deco kit piece: glass-block panel, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K5 | Deco kit piece: rounded-corner wall panels (Streamline curves), shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K6 | Deco kit piece: ziggurat crown, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K7 | Deco kit piece: stepped parapet crown, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K8 | Deco kit piece: speed-line bands, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K9 | Deco kit piece: keystone cladding, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K10 | Deco kit piece: terrazzo porch floor, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K11 | Deco kit piece: tubular porch rail, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K12 | Deco kit piece: canvas awning, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K13 | Deco kit piece: arched loggia (Mediterranean), shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K14 | Deco kit piece: barrel-tile roof, shown in the kit demo view. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K15 | Deco kit piece: vertical fin in three variants: plain, stepped, and with a sign face. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1234] | Ticketed |
| DECO-K16 | Shapes the kit can't make well (Versace villa courtyard, Raleigh pool) may be bespoke meshes with solid collision. *(§Slice 3 Deco District, Deco kit pieces)* | visual | [#1251], [#1264] | Ticketed |
| DECO-K17 | New Deco material sets, existing stucco/glass/concrete first, then CC0 from ambientCG or Poly Haven: terrazzo, keystone (coral stone), painted stucco, glass block, barrel tile, canvas; KTX2 through the pipeline; credited. *(§Slice 3 Deco District, Assets)* | visual | [#1234], [#1558] | Ticketed |
| DECO-K18 | Props reuse existing assets first (palms, Caffè Lanterna furniture, umbrellas, loungers, street furniture, cars, volleyball set); missing ones (bistro chairs, hostess stands, DJ booth, gym bars, railcar diner) from CC0 then CC BY, each credited. *(§Slice 3 Deco District, Assets)* | visual | [#1271], [#1277], [#1317], [#1324], [#1449], [#1533], [#1558] | Ticketed |
| DECO-K19 | Four heroes first, each screenshotted next to a photo of the real one by day and night, and the owner's word before the rest. *(§Slice 3 Deco District, Process)* | process | [#1239] | Ticketed |
| DECO-K20 | A test checks every building in the iconic list exists, in real order along its street. *(§Slice 3 Deco District, Iconic buildings)* | test | [#1266] | Ticketed |
| DECO-N1 | Neon is emissive, never lights: sign letters and tube outlines code-built on emissive cards and strips (signs.ts canvas text); __game.lightKeyChanges stays 0. *(§Slice 3 Deco District, Neon and night)* | visual | [#1234], [#1265], [#1356], [#1440], every ticket (rules block) | Ticketed + standing rule |
| DECO-N2 | Neon is merged into one mesh per block. *(§Slice 3 Deco District, Neon and night)* | perf | [#1234] | Ticketed |
| DECO-N3 | A slow flicker uniform on a few old signs. *(§Slice 3 Deco District, Neon and night)* | visual | [#1234], [#1265] | Ticketed |
| DECO-N4 | Medium and High get neon glow from bloom; Low (no bloom) gets an additive halo card per sign. *(§Slice 3 Deco District, Neon and night)* | visual | [#1234] | Ticketed |
| DECO-N5 | Porch ceilings and terraces glow from emissive cove strips. *(§Slice 3 Deco District, Neon and night)* | visual | [#1234] | Ticketed |
| DECO-N6 | The Brooklyner's pool glows from its water shader, as the Strip's pools do. *(§Slice 3 Deco District, Neon and night)* | visual | [#1320] | Ticketed |
| DECO-N7 | Neon is visible by day as coloured tubes; the district is busy by day (cafés, beach) as well as by night (clubs). *(§Slice 3 Deco District, Neon and night)* | visual | [#1265] | Ticketed |
| DECO-N8 | Night: a 'Free Roam: Night' choice in the lobby, its rooms held at 22:00; other rooms stay at 14:00. *(§Slice 3 Deco District, Owner decisions 2026-12-10 #1)* | net | [#1553] | Ticketed |
| DECO-NL1 | Mangle's Tropical Café (Mango's, 900 Ocean Dr) enterable: stage, dancers on the bar, salsa floor. *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1316] | Ticketed |
| DECO-NL2 | The Brooklyner (Clevelander, 1020 Ocean Dr) open-air street-level pool deck party on the Beach Club system (34 partiers, sleeps without players), swimmable via SWIM_POOLS. *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1320] | Ticketed |
| DECO-NL3 | The Palais (Palace, 1052 Ocean Dr): facade plus street show: drag performers on the sidewalk and in the road outside, a crowd watching (anchored NPCs, no interior). *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1250], [#1265], [#1556] | Ticketed |
| DECO-NL4 | M3 (M2, 1235 Washington) enterable big club: dance floor in the old theatre, DJ booth, VIP balcony, queue and bouncer. *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1317] | Ticketed |
| DECO-NL5 | Twirl (Twist, 1057 Washington) enterable: smaller, several bars, two floors (three dance floors). *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1318] | Ticketed |
| DECO-NL6 | Kill Your Idle (Kill Your Idol, 222 Española Way) enterable one-room dive bar with bar drinks (the cheap drunk). *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1319] | Ticketed |
| DECO-NL7 | Lost Weakend (Lost Weekend, 218 Española Way): facade with pool tables seen through the door. *(§Slice 3 Deco District, Nightlife table)* | visual | [#1274], [#1527] | Ticketed |
| DECO-NL8 | Do Not Sit On The Sofa (Do Not Sit On The Furniture, 423 16th St): facade. *(§Slice 3 Deco District, Nightlife table)* | names | [#1527] | Ticketed |
| DECO-NL9 | Views Café (News Café, 800 Ocean Dr): café seating where players sit and order. *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1244], [#1555] | Ticketed |
| DECO-NL10 | Venue statuses come from web listings and are checked again before the nightlife phase builds; closed venues (e.g. Story) are not built. *(§Slice 3 Deco District, Nightlife table)* | data | [#1316], [#1317], [#1318], [#1319], [#1334], [#1527] | Ticketed |
| DECO-NL11 | Exactly four enterable clubs (Mangle's, M3, Twirl, Kill Your Idle) plus the Brooklyner's open-air deck; every other venue is a lit facade with its crowd outside. *(§Slice 3 Deco District, Nightlife table)* | gameplay | [#1265], [#1316], [#1317], [#1318], [#1319], [#1320], [#1518] | Ticketed |
| DECO-40 | Clubs reuse Club Lucero's walk-in interior system (club-interior.ts, the dancers' PartyAct, the crowd allowance in people-rank.ts) and the bars' drinks (drink.ts, drunkenness and passing out, drunk-fx.ts). *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1316], [#1317], [#1318], [#1319] | Ticketed |
| DECO-41 | Each club interior is laid out by hand (M3 theatre dance floor; Twirl two floors; Kill Your Idle cramped dive; Mangle's restaurant with stage and dancers on the bar). *(§Slice 3 Deco District, Nightlife and things to do)* | visual | [#1316], [#1317], [#1318], [#1319] | Ticketed |
| DECO-42 | A bouncer and a queue outside each club. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1316], [#1317], [#1318], [#1319], [#1518], [#1554] | Ticketed |
| DECO-43 | Paying (wallet) skips the club queue. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1316], [#1317], [#1318], [#1319], [#1554] | Ticketed |
| DECO-44 | Starting a fight inside a club gets you thrown out. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1554] | Ticketed |
| DECO-45 | Sidewalk cafés: sit at a terrace table and order (the bar's drink flow served at the table), with giant cocktail glasses. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1321], [#1555] | Ticketed |
| DECO-46 | Hostesses with menus call to passers-by (barks, not text). *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1449], [#1555] | Ticketed |
| DECO-47 | On the beach: the 2v2 volleyball game on one court, the other two courts with posed players. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1324], [#1533] | Ticketed |
| DECO-48 | A muscle-beach gym with pull-up bars and benches and NPC workout loops. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1324], [#1533] | Ticketed |
| DECO-49 | Lifeguard towers you can climb. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) |
| DECO-50 | Rollerbladers and skateboarders on the beachwalk. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1324], [#1504], [#1533] | Ticketed |
| DECO-51 | A banner plane flying the beach, shared and deterministic from the tick like the gulls. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1324], [#1534], [#1559] | Ticketed |
| DECO-52 | Cruising: Ocean Drive traffic held to about 25 mph with music from open cars. *(§Slice 3 Deco District, Nightlife and things to do)* | gameplay | [#1501] | Ticketed |
| DECO-53 | Exotic cars parked along the park side of Ocean Drive (ISLA_PARKING style). *(§Slice 3 Deco District, Nightlife and things to do)* | visual | [#1502] | Ticketed |
| DECO-60 | Pedestrians near the clubs and the Brooklyner get a drunk level from the venue's crowd and the hour. *(§Slice 3 Deco District, Drunk people)* | gameplay | [#1322] | Ticketed |
| DECO-61 | Drunks weave, sit on kerbs, argue and shove each other, stumble into the road, and pass out on the beach (a sleeping NPC). *(§Slice 3 Deco District, Drunk people)* | gameplay | [#1322] | Ticketed |
| DECO-62 | Drunks throw up. *(§Slice 3 Deco District, Drunk people)* | gameplay | [#1322] | Ticketed |
| DECO-63 | Traffic brakes for drunks who stumble into the road. *(§Slice 3 Deco District, Drunk people)* | server | [#1322] | Ticketed |
| DECO-64 | The weave is a client offset round the server position, deterministic from walker id and tick, under 0.5 m so hits land where the server says (test). *(§Slice 3 Deco District, Drunk people)* | test | [#1322] | Ticketed |
| DECO-65 | Drunk clips from CMU mocap subject 137 retargeted through tools/rig; CMU licence checked when baked and credited. *(§Slice 3 Deco District, Drunk people)* | rights | [#1322], [#1558] | Ticketed |
| DECO-70 | Crowd tier: beyond about 25 m people are GPU-instanced bodies with clips baked into vertex-animation textures from the same Rocketbox characters (one draw per look batch, no mixer, no skeleton); whoever comes near swaps to the full skinned person. *(§Slice 3 Deco District, Crowds)* | visual | [#1321], [#1517] | Ticketed |
| DECO-71 | Target about 120 people in view on Medium and about 50 on Low on Ocean Drive at night, within the Low 270-draw line and frame time. *(§Slice 3 Deco District, Crowds)* | perf | [#1517], [#1519] | Ticketed |
| DECO-72 | The vertex-animation bake lives in the asset pipeline (Deco D0 groundwork). *(§Slice 3 Deco District, Crowds)* | perf | [#1517] | Ticketed |
| DECO-73 | Most of the crowd is anchored server NPCs in a sleeping pose state (position, pose, look; no per-tick work) until disturbed, then ordinary pedestrians who flee: café diners, club queues, dancers, sunbathers, passed-out drunks. *(§Slice 3 Deco District, Crowds)* | server | [#1324], [#1518], [#1532] | Ticketed |
| DECO-74 | Never client-only people: players can shoot them and every client agrees. *(§Slice 3 Deco District, Crowds)* | net | [#1321], [#1518], [#1519] | Ticketed |
| DECO-75 | Walkers follow the island rule: spawned within 450 m of a player, cleared past 650 m. *(§Slice 3 Deco District, Crowds)* | server | [#1314], [#1504] | Ticketed |
| DECO-76 | The walker cap is a per-district number (replacing ISLE_PEDS 12) measured with pnpm perf:server against the 2 ms tick gate. *(§Slice 3 Deco District, Crowds)* | perf | [#1504] | Ticketed |
| DECO-77 | People are sent only within range (as Club Lucero's 120 m) so the snapshot doesn't grow for players elsewhere. *(§Slice 3 Deco District, Crowds)* | net | [#1321], [#1501], [#1504], [#1518] | Ticketed |
| DECO-80 | Lazy destruction tables per district (D0), built on approach or hit, freed when empty, chunk ids per district. *(§Slice 3 Deco District, Destruction)* | server | [#1194] | Built (MI2 built, awaiting owner) |
| DECO-81 | Ocean Drive hotels, the clubs and the Washington Avenue heroes are destructible; filler is solid. *(§Slice 3 Deco District, Destruction)* | server | [#1325], [#1535], [#1536], [#1537] | Ticketed |
| DECO-82 | If D0 can't fit the gate, heroes are built solid first and switched on when it does. *(§Slice 3 Deco District, Destruction)* | server | [#1325] | Ticketed |
| DECO-83 | Room construction stays under rebuilds.test's 120 ms gate with Miami's ~15,000 hero chunks. *(§Slice 3 Deco District, Destruction)* | perf | [#1194], [#1325], [#1535] | Ticketed |
| DECO-90 | Spawn unchanged: Miami is only in the far proxy from spawn; Medium's first download unchanged; Miami code is a lazy chunk and its materials/props load within range. *(§Slice 3 Deco District, Performance)* | perf | [#1193], [#1306], [#1361] | Ticketed |
| DECO-91 | Perf positions on Ocean Drive (day and night), Washington Avenue at the clubs, inside M3, and on the beach at the volleyball courts, each under Low's 800k triangles and 270 draws. *(§Slice 3 Deco District, Performance)* | perf | [#1278], [#1317], [#1326] | Ticketed |
| DECO-92 | Facades merged per material per block, windows in the facade shader, flora as cards, dressing instanced, far side drawn as the kit's far shell past 150 m on Low. *(§Slice 3 Deco District, Performance)* | perf | [#1349], [#1357], [#1445] | Ticketed |
| DECO-93 | Server tick and memory checked with pnpm perf:server before and after each phase; memory target under +10 MB. *(§Slice 3 Deco District, Performance)* | perf | [#1450], [#1503], [#1507] | Ticketed |
| DECO-94 | No database or network calls in the tick. *(§Slice 3 Deco District, Performance)* | server | every ticket (rules block) | Standing rule (every ticket) |
| DECO-95 | Every street end valid and every lane reachable. *(§Slice 3 Deco District, Tests)* | test | [#1220], [#1221], [#1450] | Ticketed |
| DECO-96 | Café seats and club interiors are reachable (Vitest). *(§Slice 3 Deco District, Tests)* | test | [#1316], [#1317], [#1318], [#1319], [#1555] | Ticketed |
| DECO-97 | Screenshots: Ocean Drive by day and night from the pavement and from the park, each iconic building beside a photo, the club interiors, the beach, the mall, and the district from the high bridge (MacArthur). *(§Slice 3 Deco District, Tests)* | test | [#1227], [#1265], [#1316], [#1317], [#1318], [#1319], [#1327], [#1437], [#1446], [#1542], [#1543], [#1547], every ticket (rules block) | Ticketed + standing rule |
| DECO-100 | Build the instanced crowd tier (about 120 in view on Medium, 50 on Low). *(§Slice 3 Deco District, Owner decisions 2026-12-10)* | perf | [#1321], [#1517] | Ticketed |
| DECO-101 | Every recognisable South Beach building in, at true size; only non-iconic lots handled as filler. *(§Slice 3 Deco District, Owner decisions 2026-12-10)* | world | [#1222], [#1266], [#1425], [#1426], [#1427], [#1428] | Ticketed |

## `docs/miami-recreation/data/README.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| PKT-README-1 | Origin is Ocean Drive and 5th Street (lon −80.1319218209989, lat 25.7746580174803), projected lon-first to NAD83/UTM 17N EPSG:26917: E0 587042.3982486561, N0 2851015.7623790684; x = E − E0, z = N0 − N, y up. *(§Shared coordinate frame)* | data | [#1192] | Built (MI0 merged) |
| PKT-README-2 | Packet GeoJSON files hold local [x,z] offsets, not RFC 7946 lon/lat: every ingest reads the file's `frame`/`metadata.coordinate_frame` and asserts it matches the frame origin before use. *(§Shared coordinate frame)* | test | [#1333], [#1335], [#1336], [#1339], [#1341] | Ticketed (#1341: waterfront.py asserts each handoff-2 GeoJSON's frame and refuses one without it; #1335: frame.read_packet_collection refuses a collection without frame.py's origin) (#1333: codex_sb_landmarks.py refuses landmark-footprints.geojson without frame.py's origin) (#1336: island_realm.py reads every packet and handoff-2 GeoJSON through frame.read_packet_collection) |
| PKT-README-3 | Explicit NAVD88 columns are absolute metres; above-ground roof heights subtract a local ground control; shipped data keeps the above-ground roof and the NAVD88 ground base as separate fields. *(§Shared coordinate frame)* | data | [#1192] | Built (MI0 merged) |
| PKT-README-4 | Measured roof (height_m), county 2015 model, published completed height (with type) and planned architectural height stay separate fields; a blank roof is unknown, never silently filled. *(§Source dates and interpretation)* | data | [#1192] | Built (MI0 merged) |
| PKT-README-5 | observed_2026_status (fact, with status_evidence_date) and game_appearance_proposal (choice) stay separate; completion years of incomplete projects are forecasts (test enforces). *(§Source dates and interpretation)* | test | [#1192], [#1332] | Ticketed |
| PKT-README-6 | Landmark positions come from OSM footprints; the packet site_x/z (CVU points, partly county-derived) and roof_sample_x/z are cross-checks only. *(§Source dates and interpretation)* | rights | [#1192] | Built (MI0 merged) |
| PKT-README-7 | The CVU ≥150 m threshold pass can omit towers missing or misplaced in that registry: any OSM footprint with a LiDAR roof ≥150 m and no landmark row is found and added or explained. *(§Source dates and interpretation)* | data | [#1295], [#1332] | Ticketed |
| PKT-README-8 | County HEIGHT feet × 0.3048 is inferred (unit undocumented) and every estimate is flagged; estimated heights appear in the approximations register (test). *(§Source dates and interpretation)* | data | [#1192], every ticket (rules block) | Built (MI0 merged) |
| PKT-README-9 | No Google Maps/Earth/Street View data or imagery is used as input or reference; photo and render files are never bundled. *(§Source dates and interpretation)* | rights | every ticket (rules block) | Standing rule (every ticket) |
| PKT-README-10 | The three mandatory anchors pass in data and in game: Clevelander 20.53 m at [98.37, −673.52], Breakwater 15.78 m at [84.30, −589.34], Miami Tower 184.10 m county part at [−5959.72, 313.20] with 190.5 m top. *(§Verification and remaining gaps)* | test | [#1192], [#1222], [#1223] | Ticketed |
| PKT-README-11 | Wells Fargo Center keeps both published heights (operator 647 ft / 197.2 m, CVU 199.5 m architectural); crown/ornament may exceed a roof sample but not the architectural top. *(§Verification and remaining gaps)* | visual | [#1459] | Ticketed |
| PKT-README-12 | Remaining packet gaps stay flagged until researched: continuous terrain and water surfaces, surveyed dry-sand and dune boundaries, seawall geometry, bridge approach/underside detail, rail and platform profiles, distinct shaft footprints for newer buildings. *(§Verification and remaining gaps)* | process | [#1343], [#1344], every ticket (rules block) | Ticketed + standing rule |
| PKT-README-13 | The proposed North Squared row is omitted in game (appearance omit, status kept); the Raleigh is built from OSM because it is outside the footprint pilot. *(§File register)* | data | [#1192], [#1264] | Ticketed |
| PKT-README-14 | Nightlife venue names, addresses and 2026 status come from operator and state records; outdoor operation and schedules are treated as changeable. *(§File register)* | data | [#1334] | Built (#1334: every `nightlife.json` row keeps its operator/state `statusSources`, `statusEvidenceDate` and `statusBasis`; outdoor operation and hours are noted as changeable; `nightlife.test.ts`) |

## `docs/miami-recreation/data/measurement-notes.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| MEAS-1 | All horizontal output uses the common local metre frame (x east, z positive south, z never encodes elevation); every elevation column is orthometric metres NAVD88 (GEOID18). *(§intro)* | data | [#1192] | Built (MI0 merged) |
| MEAS-2 | A bridge deck surface, a nearby ground datum, a published tower height and a water clearance are stored as separate values and never merged into one field. *(§intro)* | data | [#1192], [#1339] | Ticketed |
| MEAS-3 | Clevelander main roof is 20.53 m above local ground (±0.5 m); its lower parts and signs are separate from the main roof. *(§Building measurements)* | test | [#1192], [#1222], [#1235] | Ticketed |
| MEAS-4 | Clevelander position: built footprint centroid within 3 m of local [98.37, −673.52] (world 4598.37, 3426.48). It is a listed MI0 known miss (OSM L-outline 5.78 m off) that MI3 must fix by hand from the LiDAR roof plan. *(§Building measurements)* | test | [#1222], [#1235] | Ticketed |
| MEAS-5 | Breakwater main roof 15.78 m (±0.5), separate lower part 11.33 m, the tall sign tower modelled separately from the roof; centroid within 3 m of local [84.30, −589.34]. *(§Building measurements)* | test | [#1192], [#1222], [#1236] | Ticketed |
| MEAS-6 | Miami Tower: the 184.10 m county-model roof part and the 190.5 m CVU architectural top bound the built height (they do not fix it); built roof from our own LiDAR (183.75 m) stays at or under 190.5 m, crown/lighting may rise to the top; world position (−1459.72, 4413.20). *(§Building measurements)* | test | [#1192], [#1223], [#1280] | Ticketed |
| MEAS-7 | Carlyle roof 16.07 m (class-6 P90 minus class-2 P50 in a 3–12 m exterior band) within 0.5 m. *(§Building measurements)* | test | [#1192], [#1222], [#1255], [#1266] | Ticketed |
| MEAS-8 | Four Seasons upper roof 236.735 m (LiDAR) within 0.5 m; the CVU 240.41 m architectural height is a different definition: a crown or ornament may reach it but not exceed it without evidence. *(§Building measurements)* | visual | [#1282] | Ticketed |
| MEAS-9 | Panorama roof 252.04 m (LiDAR) within 0.5 m; CVU 251.92 m architectural is below the measured roof, so no spire or crown is added above the roof. *(§Building measurements)* | visual | [#1192], [#1283] | Ticketed |
| MEAS-10 | Brickell City Centre: three separate shafts at their LiDAR sample positions built to Rise 158.28, EAST 156.06, Reach 158.36 m (window values, not OSM-part P90); CVU tops 158.50/157.28/153.30 m are kept as separate published values; the Reach difference and mixed roof tiers are preserved over the shared podium (county polygon 862242 is cross-check only). *(§Building measurements)* | visual | [#1192], [#1284] | Ticketed |
| MEAS-11 | Brickell Flatiron: roof sample 208.84 m above ground; its visible crown reaches the published 212.9 m completed architectural height. *(§Building measurements)* | visual | [#1462] | Ticketed |
| MEAS-12 | Towers with a LiDAR roof control (Echo 192.90 m, Jade 147.16 m and the other tower-roof-controls rows) are built within 0.5 m of it (spec section 6 tolerance), not the 1 m the TG tickets state. *(§Building measurements)* | test | [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463] | Ticketed |
| MEAS-13 | 1450 Brickell has sloped and stepped roofs: the 131.57 m sample is a mid-roof control only; the visible summit comes from a facade/crown control up to the published 152.53 m top. *(§Building measurements)* | visual | [#1463] | Ticketed |
| MEAS-14 | A roof sample (centre point plus 6×6 m patch, 30–85 m ground annulus) never defines a shaft outline; shaft outlines come from OSM parts or photos and are listed as approximations. *(§Building measurements)* | data | [#1284], [#1285], every ticket (rules block) | Ticketed + standing rule |
| MEAS-15 | No 2026 measured roof is asserted for unfinished sites; bulk estimates stay background massing and keep their estimated-height flags. *(§Building measurements)* | data | [#1192], [#1288], [#1452], [#1453] | Ticketed |
| MEAS-16 | Any CUSP extract comes from the 2026-10-22 East Florida archive, verifies SHA-256 e2616eef95dc0f9250d97ec32918fb8d166cf538070b8467a7fec3800accf96d, excludes artificial clip-closing lines and keeps each ring's source ID (archive record ordinal, ring, clip part). *(§Coast and ground)* | data | [#1192], [#1336] | Ticketed (#1336: islands.json keeps each ring as `sourceRings` [record, ring, clip part] and the archive SHA-256; the generator refuses another hash (no re-extract was needed)) |
| MEAS-17 | Built shoreline is within 5 m of CUSP (CUSP has no per-edge dates or quality, several metres of local adjustment allowed and recorded). *(§Coast and ground)* | test | [#1218], [#1219] | Ticketed |
| MEAS-18 | South Beach sand is graded from the three coastal sections (vegetation-to-sand and sand-to-water transitions, ±5 m interpretation, 2021 DEM elevations), beach cross-sections within 1 m of the controls. *(§Coast and ground)* | world | [#1218] | Ticketed |
| MEAS-19 | Miami River south-bank quay top is 1.081 m NAVD88 (P5–P95 1.000–1.102 m) at UTM E 581321–581323, N 2850428; wall height, material and continuous crest are approximations in the register. *(§Coast and ground)* | world | [#1219], [#1466] | Ticketed |
| MEAS-20 | The 5th–7th St dune-restoration line (in the county-sourced parks file) is reference geometry separate from the sand transects; no continuous dune boundary or crest exists, so the built dune line is an estimate in the register. *(§Coast and ground)* | world | [#1218], [#1446] | Ticketed |
| MEAS-21 | Shipping street widths come from OSM width/lanes (lanes × 3.3 m plus parking, spec section 5); county pavement-edge widths and lane estimates (which may include turn pockets and parking) are a cross-check only. *(§Streets and crossings)* | rights | [#1336], [#1450] | Ticketed (#1336: island-streets.json widths are OSM width, OSM lanes × 3.3 m or the class default, with `widthSource`; no county width ships (test)) |
| MEAS-22 | Ocean Drive's current layout, municipal turn restrictions, pedestrian malls (Lincoln Road, Española Way) and temporary events are confirmed independently with a dated source; county one-way codes (B/FT/TF: 979/444/136) are cross-check only. *(§Streets and crossings)* | gameplay | [#1220], [#1450] | Ticketed |
| MEAS-23 | Bridge deck samples (class 17, 6 m along × 5 m across, ≥25 points; Brickell Ave 6×8 m strips) are re-stationed along OSM bridge ways; the county Bridge GIS x/z axes never ship; FHWA length is a separate boundary definition from noaa_axis_span_m. *(§Streets and crossings)* | rights | [#1227], [#1228], [#1229], [#1230], [#1339] | Ticketed |
| MEAS-24 | MacArthur westbound deck (FHWA 870771) within 0.3 m of its 19 samples 7.023–22.324 m NAVD88; eastbound (870772) of its 19 samples 6.883–22.204 m. *(§Streets and crossings)* | test | [#1227] | Ticketed |
| MEAS-25 | MacArthur directional structures are about 752.2 m (WB) and 748.0 m (EB) long with 24.3 m and 23.9 m out-to-out widths (FHWA). *(§Streets and crossings)* | world | [#1227] | Ticketed |
| MEAS-26 | South Miami Avenue west (874663) deck within 0.3 m of 10 samples 5.776–9.746 m NAVD88 and east (874664) of 10 samples 5.776–9.736 m. *(§Streets and crossings)* | test | [#1228] | Ticketed |
| MEAS-27 | Brickell Key Drive bridge deck within 0.3 m of its 12 samples 2.719–4.242 m NAVD88. *(§Streets and crossings)* | test | [#1230] | Ticketed |
| MEAS-28 | Brickell Avenue bridge (FHWA 870759): deck within 0.3 m of 6 samples 7.591–9.671 m NAVD88; structure 127.7 m long and 30.4 m wide. *(§Streets and crossings)* | world | [#1229] | Ticketed |
| MEAS-29 | Movable-leaf state, deck underside, span/shore extents and clearance above tidal water are not in the deck samples: soffit, piers and navigation clearance are estimates in the register (Brickell Ave samples describe the closed leaf). *(§Streets and crossings)* | data | [#1227], [#1228], [#1229], [#1485] | Ticketed |
| MEAS-30 | Rail geometry ships from OSM railway ways and stations; the county GTFS (effective 2026-11-23 to 2027-04-25: 9 Metrorail, 6 Metromover, 2 MIA Mover shapes, 91 stop IDs) is a cross-check only. *(§Rail)* | rights | [#1300], [#1471], [#1472], [#1473] | Ticketed |
| MEAS-31 | Guideway tops within 0.5 m of the LiDAR controls: 24 Metromover samples 17.426–26.226 m NAVD88, 25 Metrorail samples 24.008–26.017 m NAVD88 near the Miami River. *(§Rail)* | test | [#1471], [#1472] | Ticketed |
| MEAS-32 | The class-17 control is the guideway top surface, not a rail head, slab or parapet; passage clearance, station envelopes and platform heights are unmeasured and must be estimates in the register. *(§Rail)* | data | [#1343], [#1470], [#1471], [#1472], [#1473] | Ticketed |
| MEAS-33 | PortMiami tunnel: twin bores about 1,280 m long, two lanes each, 11.89 m interior diameter; portals sized to that bore; the ~36.58 m depth to structure bottom is never used as a roadway elevation. *(§Port and airport scale)* | world | [#1495] | Ticketed |
| MEAS-34 | Port channels: the north cruise channel widens from 121.9 m at Lummus Island to 274.3 m at Dodge Island; the south cargo channel is 134.1 m wide (directory description). *(§Port and airport scale)* | world | [#1495], [#1506] | Ticketed |
| MEAS-35 | MIA runways are reference scale only (09-27 3,967.3×45.7 m, 08R-26L 3,202.2×61.0 m, 12-30 2,852.9×45.7 m, 08L-26R 2,621.3×45.7 m; no thresholds, taxiways or aprons): used only if MIA appears in a backdrop. *(§Port and airport scale)* | world | [#1307] | Ticketed |

## `docs/miami-recreation/data/nightlife-southbeach.csv`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-NL-mango-s-tropical-cafe | Mango's Tropical Cafe (Mangle's Tropical Cafe) at 900 Ocean Drive is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key mangos). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1247], [#1265], [#1316], [#1334] | Ticketed |
| DATA-NL-m2-miami | M2 Miami (M3) at 1235 Washington Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key m2). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1317], [#1334], [#1552] | Ticketed |
| DATA-NL-twist-south-beach | Twist South Beach (Twirl) at 1057 Washington Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key twist). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1318], [#1334], [#1552] | Ticketed |
| DATA-NL-palace-bar-restaurant | Palace Bar & Restaurant (The Palais) at 1052 Ocean Drive is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key palace). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1250], [#1265], [#1334] | Ticketed |
| DATA-NL-kill-your-idol | Kill Your Idol (Kill Your Idle) at 222 Española Way is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key kill-your-idol). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1274], [#1319], [#1334] | Ticketed |
| DATA-NL-lost-weekend | Lost Weekend (Lost Weakend) at 218 Española Way is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key lost-weekend). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1274], [#1334], [#1527] | Ticketed |
| DATA-NL-clevelander-beach-club | Clevelander Beach Club (The Brooklyner pool deck) at 1020 Ocean Drive is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key clevelander-beach-club). *(+ handoff-2/nightlife/nightlife-southbeach-additions.csv)* | data | [#1235], [#1320], [#1334] | Ticketed |
| DATA-NL-mac-s-club-deuce | Mac's Club Deuce at 222 14th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key club-deuce). | data | [#1334], [#1527] | Ticketed |
| DATA-NL-the-abbey-brewing-company | The Abbey Brewing Company at 1115-1117 16th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key abbey-brewing). | data | [#1334], [#1356], [#1378], [#1382], [#1527] | Ticketed |
| DATA-NL-bodega-taqueria-y-tequila-south-beach | Bodega Taqueria y Tequila South Beach at 1220 16th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage) (also landmark key bodega-south-beach). | data | [#1334], [#1356], [#1382], [#1527] | Ticketed |

## `docs/miami-recreation/data/requirements.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| PKT-REQ-1 | South Beach detail area covers 5th to 17th Street (north to the Collins Canal) and West Avenue to the Atlantic; every footprint inside is built. *(§Miami recreation requirements (intro))* | world | [#1218], [#1220], [#1222] | Ticketed |
| PKT-REQ-2 | Mainland detail area covers Rickenbacker Causeway to I-95 and Biscayne Bay, with Downtown north to the I-395 approach; every footprint inside is built. *(§Miami recreation requirements (intro))* | world | [#1221], [#1223], [#1233] | Ticketed |
| PKT-REQ-3 | The wider silhouette preserves Biscayne Bay, the Miami Beach barrier island, Brickell Key, the Miami River mouth, PortMiami and the causeway crossings. *(§Miami recreation requirements (intro))* | world | [#1193], [#1219], [#1227], [#1231], [#1485], [#1495] | Ticketed |
| PKT-REQ-4 | All geometry uses the packet's common metre frame (origin Ocean Drive and 5th Street, UTM 17N, x east, z south), never scaled. *(§Miami recreation requirements (intro))* | data | [#1192], [#1193], [#1222], [#1223] | Ticketed |
| PKT-REQ-5 | Atlantic Ocean and Biscayne Bay stay on opposite sides of the Miami Beach barrier island (no water connection except the real cuts: Government Cut and the Collins Canal tail). *(§Geographic checks)* | world | [#1193], [#1218] | Ticketed |
| PKT-REQ-6 | Brickell Key keeps its enclosed island outline at the Miami River mouth, shoreline within 5 m of CUSP. *(§Geographic checks)* | world | [#1219], [#1467] | Ticketed |
| PKT-REQ-7 | Brickell Key measures about 317 m across at latitude 25.767 deg (Oct 2026 compilation). *(§Geographic checks)* | world | [#1219] | Ticketed |
| PKT-REQ-8 | The Miami River measures about 59 m bank to bank at longitude -80.189 deg. *(§Geographic checks)* | world | [#1219] | Ticketed |
| PKT-REQ-9 | The PortMiami islands (Dodge/Lummus) are preserved as their own land masses. *(§Geographic checks)* | world | [#1309], [#1495] | Ticketed |
| PKT-REQ-10 | Fisher Island stays a separate land mass (not joined to South Pointe or Virginia Key). *(§Geographic checks)* | world | [#1303], [#1489] | Ticketed |
| PKT-REQ-11 | Ocean Drive cross-section runs west to east in this order: Art Deco street wall, cafe frontage, roadway, Lummus Park lawns and palms, Beachwalk, dune/vegetation transition, sand, water. *(§Geographic checks)* | world | [#1218], [#1220], [#1446], [#1449] | Ticketed |
| PKT-REQ-12 | Flamingo Park stays inland (west of Washington Avenue), from the parks file polygon. *(§Geographic checks)* | world | [#1220], [#1276], [#1439] | Ticketed |
| PKT-REQ-13 | Espanola Way is pedestrian-only on the designated block between Washington Avenue and Drexel Avenue (parks-beach.geojson pedestrian reach). *(§Geographic checks)* | world | [#1274] | Ticketed |
| PKT-REQ-14 | The Atlantic beach grades gradually from the dune toward the waterline (no steps), from the coastal section controls and 2021 DEM. *(§Geographic checks)* | world | [#1218], [#1338] | Ticketed |
| PKT-REQ-15 | Visible sand width at the three 2023 coastal sections is about 103, 134 and 112 m (+/-5 m interpretation tolerance). *(§Geographic checks)* | world | [#1218] | Ticketed |
| PKT-REQ-16 | Near the Miami River mouth, hard quays are distinguished from natural or sandy shoreline; every waterfront edge is typed. *(§Geographic checks)* | world | [#1219], [#1341] | Ticketed (data part built: #1341 types the river banks: Codex hard reaches, rule-typed quays/walls, no beach in the river) |
| PKT-REQ-17 | South-bank hard-edge pilot: top surface 1.081 m NAVD88 (2021 LiDAR ground-class median) at -80.18900003, 25.76968469, a control for a 2 x 0.5 m strip. *(§Geographic checks)* | world | [#1219], [#1341] | Ticketed (data part built: #1341 carries the 1.081 m measured edge top on its reach) |
| PKT-REQ-18 | Each physical control keeps its own elevation reference (NAVD88) and every NAVD88 value converts to game y through one MSL_NAVD88 constant. *(§Geographic checks)* | data | [#1192], [#1219], [#1227], [#1228], [#1229], [#1230], [#1338] | Ticketed |
| PKT-REQ-19 | Street centerlines, grid spacing, intersection relationships and approach curves follow the source street geometry. *(§Geographic checks)* | world | [#1220], [#1221], [#1450] | Ticketed |
| PKT-REQ-20 | Paved widths and travel directions follow the measured methods (pavement-edge width medians, lane-based estimates flagged), checked against current local evidence on redesigned streets. *(§Geographic checks)* | world | [#1220], [#1221], [#1450] | Ticketed |
| PKT-REQ-21 | Where a recent change affects a recognizable block (Ocean Drive 5th Street bike-lane extension / Ocean Drive access), traffic access and cycle-lane placement follow independent municipal evidence (City of Miami Beach Ocean Drive project). *(§Geographic checks)* | world | [#1220], [#1450], [#1451] | Ticketed |
| PKT-REQ-22 | MacArthur Causeway: paired high carriageways (752/748 m structures, LiDAR deck 6.9-22.3 m NAVD88), decks within 0.3 m of samples, distinct from the narrower low Venetian spans. *(§Geographic checks)* | world | [#1227], [#1231], [#1485] | Ticketed |
| PKT-REQ-23 | Paired South Miami Avenue spans over the river, decks within 0.3 m of the LiDAR samples. *(§Geographic checks)* | world | [#1228] | Ticketed |
| PKT-REQ-24 | Brickell Avenue drawbridge over the river (drawbridge system), decks within 0.3 m of samples. *(§Geographic checks)* | world | [#1229] | Ticketed |
| PKT-REQ-25 | Brickell Key Drive bridge/approach from the deck controls. *(§Geographic checks)* | world | [#1230] | Ticketed |
| PKT-REQ-26 | Rickenbacker Causeway keeps its real alignment. *(§Geographic checks)* | world | [#1231], [#1232], [#1492] | Ticketed |
| PKT-REQ-27 | Julia Tuttle Causeway keeps its real alignment (at least as far scenery north of the detail area). *(§Geographic checks)* | world | [#1307], [#1416] | Ticketed; owner decision pending (Julia Tuttle) |
| PKT-REQ-28 | Metrorail and Metromover keep their different alignments and their transfer points (shared stations such as Government Center and Brickell). *(§Geographic checks)* | world | [#1300], [#1471], [#1472], [#1473] | Ticketed |
| PKT-REQ-29 | Brickell Station, Government Center, Historic Overtown/Lyric Theatre and MiamiCentral stations have correct relative positions. *(§Geographic checks)* | world | [#1464], [#1471] | Ticketed |
| PKT-REQ-30 | Metromover reads as a lighter elevated people mover than Metrorail (slimmer single-lane guideway, smaller columns, smaller stations). *(§Geographic checks)* | visual | [#1300], [#1470], [#1472], [#1473] | Ticketed |
| PKT-REQ-31 | MiamiCentral has its own Brightline/Tri-Rail approach and platform system, separate from Metrorail/Metromover. *(§Geographic checks)* | world | [#1557] | Ticketed |
| PKT-REQ-32 | Metrorail and Metromover guideway heights near the Miami River crossings match the 49 LiDAR top-surface samples. *(§Geographic checks)* | world | [#1471], [#1472] | Ticketed |
| PKT-REQ-33 | Landmarks are anchored by frontage and tower cluster (towers on their real street frontage and cluster). *(§Geographic checks)* | world | [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463], [#1464] | Ticketed |
| PKT-REQ-34 | Brickell City Centre keeps separate high shafts (Rise 158.28, EAST 156.06, Reach 158.36 m roofs) over a low retail ribbon. *(§Geographic checks)* | world | [#1223], [#1284] | Ticketed |
| PKT-REQ-35 | Roof-part massing, tower location points and measured heights are kept distinct (roof at measured roof; architectural top only for spires/crowns). *(§Geographic checks)* | data | [#1192], [#1223], [#1280], [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463], [#1464] | Ticketed |
| PKT-REQ-36 | Shape and spacing of the skyline from across the river and bay are matched before fine facade details. *(§Geographic checks)* | process | [#1225], [#1226] | Ticketed |
| PKT-REQ-37 | Each skyline project stores its factual 2026 status and evidence date separately from the proposed game appearance; the scene may mix completion dates. *(§Proposed game skyline)* | data | [#1192], [#1288], [#1289], [#1290], [#1291], [#1292], [#1293] | Ticketed |
| PKT-REQ-38 | Waldorf Astoria shown future-complete with all nine offset reflective cubes and a finished cap, no active cranes. *(§Proposed game skyline)* | visual | [#1288] | Ticketed |
| PKT-REQ-39 | Waldorf Astoria top at its 317.30 m CVU planned architectural height (project text 319.7 m kept as alternate evidence). *(§Proposed game skyline)* | visual | [#1288], [#1306] | Ticketed |
| PKT-REQ-40 | Cipriani Residences future-complete at about 286.2 m architectural (not the 950 ft structural figure). *(§Proposed game skyline)* | visual | [#1289] | Ticketed |
| PKT-REQ-41 | Baccarat Residences future-complete at its 254.51 m planned architectural top. *(§Proposed game skyline)* | visual | [#1290] | Ticketed |
| PKT-REQ-42 | Okan Tower at a late vertical stage: visible Downtown crane above open upper slabs and columns, a partially glazed lower tower, about floor 50 of the planned 275.23 m, tulip crown absent. *(§Proposed game skyline)* | visual | [#1291] | Ticketed |
| PKT-REQ-43 | 1428 Brickell at its October 2026 stage: about 30 concrete storeys, some lower glazing, exposed slab/column cycles above the glazing, partial enclosure and two outboard cranes (planned 262.59 m not built). *(§Proposed game skyline)* | visual | [#1292] | Ticketed |
| PKT-REQ-44 | Mercedes-Benz Places shown as a West Brickell crane site with partial orthogonal volumes, exposed floors and an interrupted upper profile; crane count and built floor count recorded as provisional. *(§Proposed game skyline)* | visual | [#1293] | Ticketed |
| PKT-REQ-45 | North Squared is kept out of the built Brickell City Centre skyline (landmarks.json appearance 'omit'). *(§Proposed game skyline)* | world | [#1192], [#1284], [#1295], [#1345], [#1453] | Ticketed |
| PKT-REQ-46 | Other threshold-register construction rows have no chosen game stage until one is decided and recorded (Santander, LOFTY, Downtown 6th, E11EVEN Beyond, Legacy). *(§Proposed game skyline)* | process | [#1452], [#1453] | Ticketed |
| PKT-REQ-47 | Former Mandarin Oriental on Brickell Key (demolished April 12, 2026) is legacy geometry/cleared lot; the two proposed replacement towers are not built. *(§Proposed game skyline)* | world | [#1298], [#1467] | Ticketed |
| PKT-REQ-48 | Confirm landmark coordinates, the shared metre scale, and the relationships between major shorelines, islands, crossings and rail corridors. *(§Acceptance evidence)* | test | [#1192], [#1225], [#1226] | Ticketed |
| PKT-REQ-49 | Compare high-visibility shoreline sections (Lummus beach, river mouth, Brickell Key, bayfront) with source imagery at its documented acquisition date. *(§Acceptance evidence)* | test | [#1218], [#1219] | Ticketed |
| PKT-REQ-50 | Comparison view: Clevelander and Breakwater from Ocean Drive. *(§Acceptance evidence)* | test | [#1235], [#1236], [#1542] | Ticketed |
| PKT-REQ-51 | Comparison view: the historic district from Lummus Park. *(§Acceptance evidence)* | test | [#1225], [#1446], [#1542] | Ticketed |
| PKT-REQ-52 | Comparison view: the paired Icon Brickell towers from the Miami River. *(§Acceptance evidence)* | test | [#1285], [#1545] | Ticketed |
| PKT-REQ-53 | Comparison view: Brickell City Centre from its SE 7th and SE 8th Street approaches. *(§Acceptance evidence)* | test | [#1284], [#1545] | Ticketed |
| PKT-REQ-54 | Comparison view: the high-rise skyline from Biscayne Bay. *(§Acceptance evidence)* | test | [#1225], [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463], [#1545] | Ticketed |
| PKT-REQ-55 | Use the landmark roof and architectural-height fields according to their definitions in checks. *(§Acceptance evidence)* | test | [#1223], [#1280], [#1295], [#1456], [#1457], [#1458], [#1459], [#1460], [#1461], [#1462], [#1463], [#1464] | Ticketed |
| PKT-REQ-56 | Compare the three crane sites from at least one view showing unfinished floors and cranes together. *(§Acceptance evidence)* | test | [#1294] | Ticketed |
| PKT-REQ-57 | Keep the documented street address, station or site position stable when changing a game building's completion stage. *(§Acceptance evidence)* | test | [#1288], [#1289], [#1290], [#1291], [#1292], [#1293], [#1294] | Ticketed |
| PKT-REQ-58 | Preserve source dates, the elevation datum, distinct deck/road/water measurements and the profile's geographic coverage in the data and its review. *(§Acceptance evidence)* | data | [#1192], [#1339] | Ticketed |
| PKT-REQ-59 | Report uncertainties at grade joins, bridge navigation passages, tower shafts and dunes before treating them as fixed. *(§Acceptance evidence)* | process | [#1218], [#1227], [#1228], [#1229], [#1284], [#1338], [#1343] | Ticketed |
| PKT-REQ-60 | Approximate low-visibility furniture, ordinary storefront detail and unmeasured vegetation density where it keeps local character; flag conspicuous approximations. *(§Acceptance evidence)* | process | every ticket (rules block) | Standing rule (every ticket) |
| PKT-REQ-61 | Resolve county-data commercial reuse before distributing assets derived from county layers (county data never ships; cross-check only). *(§Acceptance evidence)* | rights | every ticket (rules block) | Standing rule (every ticket) |

## `docs/miami-recreation/data/rights.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| RIGHTS-1 | None of the nine county items (Building Footprint 2D, 2015 Miami Building Features, Street Network, Edge of Pavement, Municipal Park Boundary, Beach Areas, Paved Path, Bridge GIS, Static GTFS) or any value derived from them ships; they are an offline cross-check only. *(§Exact county items reviewed)* | rights | every ticket (rules block) | Standing rule (every ticket) |
| RIGHTS-2 | Commercial use of county-derived exports stays unconfirmed; the source switches only on written permission from gis@miamidade.gov (one importer flag), and the open questions (terms, attribution, upstream contributors, redistribution of modified vectors and 3D) stay recorded. *(§Exact county items reviewed)* | process | [#1192] | Built (MI0 merged) |
| RIGHTS-3 | Nothing is taken from the county eMaps print view (it restricts commercial reproduction); Florida public-records case law is not relied on to ship county data. *(§Exact county items reviewed)* | rights | every ticket (rules block) | Standing rule (every ticket) |
| RIGHTS-4 | Parks, beach areas and paved paths ship from OSM/Overture land use; the packet's parks-beach.geojson and the island public realm's 14 park polygons and six county paved paths are cross-check only. *(§Exact county items reviewed)* | rights | [#1276], [#1299], [#1336], [#1439], [#1468] | Ticketed (#1336: island parks, golf, gardens, beaches from OSM/Overture only in island-features.json; the 14 county park polygons and six paths are not read (test)) |
| RIGHTS-5 | Ground heights from the NOAA 2021 DEM (InPort 76039, CC0) carry source and vintage credit in CREDITS.md when they ship. *(§Other sources)* | rights | [#1338], [#1558] | Ticketed |
| RIGHTS-6 | Positions interpreted from the NOAA 2023 orthophoto (InPort 71599, CC0) or USDA NAIP (waterfront observations, basin traces, terminal and crane points, vegetation cover) carry source and vintage credit in CREDITS.md when they ship. *(§Other sources)* | rights | [#1336], [#1558] | Ticketed (#1336: island-landmarks.json and vegetation-density.json carry source and imagery year; NOAA 2023 orthophoto, the 2021 DEM and NAIP in CREDITS.md and the in-game map-data credits) |
| RIGHTS-7 | NOAA 2021 LiDAR (InPort 76028, CC0) is credited with its vintage and original contributor (Miami-Dade ITD). *(§Other sources)* | rights | [#1192] | Built (MI0 merged) |
| RIGHTS-8 | CUSP shoreline is credited to NOAA NGS with its 2026-10-22 archive date. *(§Other sources)* | rights | [#1192] | Built (MI0 merged) |
| RIGHTS-9 | Photos and promotional renders on building-directory, developer, venue, architect and CVU pages keep their own rights: none is committed, traced into a texture or copied (facts only); their logos and text stay out. *(§Other sources)* | rights | [#1332], [#1334], every ticket (rules block) | Ticketed + standing rule |
| RIGHTS-10 | Each Commons photo reference keeps its author, licence and required attribution string alongside the link (links only, nothing bundled). *(§Other sources)* | rights | [#1332], [#1558] | Ticketed |
| RIGHTS-11 | Only photos whose Commons file-page licence was checked are referenced; licences limited to CC0/CC BY/CC BY-SA. *(§Other sources)* | rights | [#1332] | Ticketed |

## `docs/miami-recreation/data/visual-specifications.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| PKT-VIS-1 | Dimensions come from the measurement files, not from photos; photos set silhouette, rhythm, colour and activity. *(§Miami visual references (intro))* | process | [#1192], [#1332] | Ticketed |
| PKT-VIS-2 | Photos taken during construction, early reopening or at dusk are evidence of that stage and lighting only (not of the finished day look). *(§Miami visual references (intro))* | process | [#1263], [#1264], [#1332] | Ticketed |
| PKT-VIS-3 | Reference photos are linked with their Commons file-page credits and terms, never bundled in the repo. *(§Miami visual references (intro))* | rights | [#1215], [#1332] | Ticketed |
| PKT-VIS-4 | Ocean Drive frontage from Lummus Park: a nearly continuous low-rise hotel street wall with white and cream walls, stepped parapets, rounded corners and repeated horizontal eyebrows. *(§South Beach)* | visual | [#1234], [#1349], [#1365], [#1366] | Ticketed |
| PKT-VIS-5 | Lummus Park is a real grassy palm belt with recurrent clusters of tall coconut palms that obscure much of the Atlantic in street-level views from Ocean Drive. *(§South Beach)* | visual | [#1277], [#1445], [#1446] | Ticketed |
| PKT-VIS-6 | Awnings, umbrellas and cafe terraces activate the Ocean Drive curb. *(§South Beach)* | visual | [#1265], [#1449] | Ticketed |
| PKT-VIS-7 | Ocean Drive shows the protected green cycle corridor and curb parking seen in the 2023 view (or the current municipal layout). *(§South Beach)* | visual | [#1220], [#1451] | Ticketed |
| PKT-VIS-8 | Clevelander: pale squared corner block, deep dark window openings, shallow parapet steps, low fence along the active patio, and an open courtyard with a dense screen of palms. *(§South Beach)* | visual | [#1235] | Ticketed |
| PKT-VIS-9 | Breakwater: reads vertically through its tall central sign tower/fin and symmetrical wings, royal-blue lettering and bands on light walls, a green-toned low awning, blue patio fence, and horizontal eyebrows as distinct silhouette cues. *(§South Beach)* | visual | [#1236] | Ticketed |
| PKT-VIS-10 | Delano from Collins: pale hotel, stepped symmetrical upper outline, thin central fin rising above the upper rooms, dark repeated window/balcony pockets and a broad entrance canopy; reopened state (June 2026), no 2025 construction equipment or barricades. *(§South Beach)* | visual | [#1263] | Ticketed |
| PKT-VIS-11 | Brickell City Centre Rise: broad near-rectangular slab with light horizontal balcony bands; from the west, vertical bays of varying widths break the stripe rhythm and the upper line inclines slightly. *(§Brickell and Downtown)* | visual | [#1284] | Ticketed |
| PKT-VIS-12 | Brickell City Centre Reach: Rise palette, strong white outer grid framing darker balcony strips, distinct vertical divisions, dark retail wall at its base; tower point north and east of Rise. *(§Brickell and Downtown)* | visual | [#1284] | Ticketed |
| PKT-VIS-13 | Brickell City Centre EAST: darker tall glazed vertical prism with repeated pale projecting fins on the street side, a broad dark retail podium, and a cap rising past the last balcony band. *(§Brickell and Downtown)* | visual | [#1284] | Ticketed |
| PKT-VIS-14 | Brickell City Centre retail and canopy scale stays visibly below the towers. *(§Brickell and Downtown)* | visual | [#1284], [#1422] | Ticketed |
| PKT-VIS-15 | Icon Brickell: two residential shafts on the water-side half and the hotel (W Miami) shaft nearer Brickell Avenue, separate vertical profiles over a shared podium and pool landscape, a narrow tower-to-river transition and an open bridge/river corridor between buildings. *(§Brickell and Downtown)* | visual | [#1285] | Ticketed |
| PKT-VIS-16 | Infinity at Brickell: one rounded long edge, repeating thin pale balcony plates, darker recessed glazing and a clear rounded crown lip; at dusk/night ordinary interior lights through the bands. *(§Brickell and Downtown)* | visual | [#1463] | Ticketed |
| PKT-VIS-17 | 1450 Brickell: reflective green-blue glass planes, asymmetric upper edges, an angled face visible from the avenue, pale narrow floor lines less prominent than neighbouring balcony grids; the rear reads as a broader office slab. *(§Brickell and Downtown)* | visual | [#1463] | Ticketed |
| PKT-VIS-18 | Jade at Brickell Bay: pale vertical strips interrupt darker horizontal balcony bands; a lower waterfront base ahead of the tower; land entrance with broad pale stairs and a curved transparent canopy on slender framing. *(§Brickell and Downtown)* | visual | [#1463] | Ticketed |
| PKT-VIS-19 | Marquis: dark slender L-shaped high slab with a shallow light rooftop enclosure and a separate podium. *(§Brickell and Downtown)* | visual | [#1456] | Ticketed |
| PKT-VIS-20 | 900 Biscayne Bay: wider turquoise bays, rounded outer curves and stronger pale vertical framing. *(§Brickell and Downtown)* | visual | [#1456] | Ticketed |
| PKT-VIS-21 | Marquis and 900 Biscayne stay visibly distinct from One Thousand Museum's white exterior ribs. *(§Brickell and Downtown)* | visual | [#1456] | Ticketed |
| PKT-VIS-22 | SLS Brickell (1300 S Miami Ave): deep thin white balcony bands stacked tightly across a dark glazed body; angled mass and colour accents distinguish the podium at the street. *(§Brickell and Downtown)* | visual | [#1463] | Ticketed |
| PKT-VIS-23 | SLS Brickell (1300 S Miami Ave) and SLS Lux (801 S Miami Ave) are separate landmarks at their own addresses. *(§Brickell and Downtown)* | data | [#1461], [#1463] | Ticketed |
| PKT-VIS-24 | Riverfront: dark water and a hard quay with a narrow palm-lined edge under lower plinths and tall shafts. *(§Brickell and Downtown)* | visual | [#1219], [#1298], [#1465], [#1466] | Ticketed |
| PKT-VIS-25 | Brickell Avenue Bridge: pale masonry control volumes, dark green steel beneath, repeating low pale railings and fender piles. *(§Brickell and Downtown)* | visual | [#1229] | Ticketed |
| PKT-VIS-26 | MacArthur Causeway rises much higher than the Venetian spans, on repeated thin piers. *(§Brickell and Downtown)* | visual | [#1227] | Built (F2 #1570, PR awaiting the owner) |
| PKT-VIS-27 | At night MacArthur has evenly spaced warm-white roadway lamps whose light mirrors across the water. *(§Brickell and Downtown)* | visual | [#1227] | Ticketed |
| PKT-VIS-28 | Waldorf Astoria completed view: the staggered stack carried through the ninth offset cube, cubes of visibly unequal overhang, reflective blue-silver glazing, per BAMO's full-exterior description. *(§Construction and finished alternatives)* | visual | [#1288] | Ticketed |
| PKT-VIS-29 | Cipriani completed view: soft curved narrow silhouette, nearly full-height glass body with thin horizontal bands, stepped upper lines and the finished crown, no staging above the glazing. *(§Construction and finished alternatives)* | visual | [#1289] | Ticketed |
| PKT-VIS-30 | Baccarat completed view: long balcony bands running through a gently curved riverfront shaft over a broad low waterfront podium, gently rounded upper termination. *(§Construction and finished alternatives)* | visual | [#1290] | Ticketed |
| PKT-VIS-31 | Crane sites (Okan, 1428 Brickell, Mercedes-Benz Places) keep visible exposed slabs and unfinished enclosure. *(§Construction and finished alternatives)* | visual | [#1291], [#1292], [#1293], [#1455] | Ticketed |
| PKT-VIS-32 | Okan keeps its tulip-shaped design distinction (shaft shaped toward the planned tulip form) while the crown itself is absent at the chosen stage. *(§Construction and finished alternatives)* | visual | [#1291] | Ticketed |
| PKT-VIS-33 | 1428 Brickell shows the difference between its rounded eastern facade and the planned west photovoltaic glazing strip. *(§Construction and finished alternatives)* | visual | [#1292] | Ticketed |
| PKT-VIS-34 | Mercedes-Benz Places shows stacked orthogonal volumes. *(§Construction and finished alternatives)* | visual | [#1293] | Ticketed |
| PKT-VIS-35 | Miami Tower by day: broad striped base and a slender profile formed by stacked setback tiers (roof part 184.10 m, top 190.5 m). *(§Construction and finished alternatives)* | visual | [#1280] | Ticketed |
| PKT-VIS-36 | Miami Tower at night: a programmable colour scheme (e.g. red) lights the horizontal rows along the shaft while surrounding offices vary window by window; program and schedule vary. *(§Construction and finished alternatives)* | visual | [#1280], [#1423] | Ticketed |
| PKT-VIS-37 | Towers with no verified feature lighting in the register use contextual residential/office window lighting and street lighting only (no invented colour programs). *(§Construction and finished alternatives)* | visual | [#1306], [#1308], [#1310], [#1385], [#1423] | Ticketed |
| PKT-VIS-38 | Under-construction floors at night show concentrated work lights with broad dark openings. *(§Construction and finished alternatives)* | visual | [#1287], [#1291], [#1292], [#1293], [#1455] | Ticketed |

## `docs/miami-recreation/data/islands/README.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| ISL-1 | GeoTIFF sampling uses the pixel-centre convention: local x = centre easting − 587042.3982486561, z = 2851015.7623790684 − centre northing, on the 4 m lattice aligned to the origin. *(§Frame and vertical measurements)* | test | [#1338] | Ticketed |
| ISL-2 | Raster cells with NoData −9999 (water and voids) are never sampled as ground; the 21 Brickell/Downtown land cells left as NoData are filled from neighbours and listed. *(§Frame and vertical measurements)* | data | [#1338] | Ticketed |
| ISL-3 | DEM values are already metres NAVD88 (2-US-survey-ft source converted at 1200/3937 m/ft and area-averaged to 4 m): no further unit conversion is applied. *(§Frame and vertical measurements)* | data | [#1338] | Ticketed |
| ISL-4 | Negative NAVD88 values inside the land mask (low intertidal land, edge or date mismatch) are not built below the sea: clamped or flagged per cell and listed. *(§Frame and vertical measurements)* | world | [#1338] | Ticketed |
| ISL-5 | MSL_NAVD88 = −0.272 m (NOAA Virginia Key 8723214 datums) replaces the −0.25 m estimate in frame.ts; MHW +0.047 and MLLW −0.614 are station reference levels, not bay-wide water observations; every ticket uses the frame.ts constant. *(§Frame and vertical measurements)* | data | [#1227], [#1228], [#1229], [#1230], [#1338] | Ticketed |
| ISL-6 | Island building heights come from our own LiDAR pass on OSM outlines; the packet's county-footprint heights (5,178 measured, 206 county model, 172 estimates) are a cross-check, with per-island counts reported against island-building-coverage.csv. *(§Measurement methods)* | data | [#1335] | Built (#1335, PR awaiting the owner: per-island coverage table in approximations.md) |
| ISL-7 | Brickell Key appears in both packets: footprints are matched by id before combining so no building is doubled (test). *(§Measurement methods)* | test | [#1335] | Built (#1335, PR awaiting the owner: matched by OSM id, unique-id test) |
| ISL-8 | Post-2021 construction is excluded from the LiDAR height join: buildings completed, replaced or cleared after 2021 (Terminal AA 2025, Terminal G under construction, Mandarin Oriental cleared April 2026) take published heights or a status-driven appearance, with the evidence date. *(§Measurement methods)* | data | [#1335], [#1467], [#1496], [#1497] | Ticketed (#1335: Terminal AA takes no 2021 roof and carries statusEvidenceDate; Terminal G and the Mandarin site have no footprint (listed)) |
| ISL-9 | Island streets keep closures and private access separate: Fisher Island roads are private (golf carts) with no public road link, Star Island has a gatehouse; directions follow the OSM oneway data. *(§Measurement methods)* | gameplay | [#1336], [#1450], [#1486], [#1489] | Ticketed (#1336: island-streets.json `access` from OSM (Fisher and Star Island drives private), oneway from OSM; Fisher has no road link (test). Golf-cart rules and the Star gatehouse node are not in Overture's segment data) |
| ISL-10 | Road surfaces follow the 2,904 street ground controls (DEM samples near the start, middle and end of each eligible segment) within 0.3 m. *(§Measurement methods)* | test | [#1338] | Ticketed |
| ISL-11 | Island bridge decks use only accepted class-17 samples (6×5 m windows, at least 25 returns, IQR at most 1.3 m, median); Port Boulevard carriageways 23.29 and 23.32 m NAVD88 within 0.3 m. *(§Measurement methods)* | test | [#1232], [#1233], [#1339] | Ticketed |
| ISL-12 | The William Powell Bridge profile (peak 26.97 m NAVD88) sits on county Street Network axis 19948 (about 19 m from the county inventory axis): it and every island-bridge-decks.csv row are re-stationed onto OSM bridge ways before shipping. *(§Measurement methods)* | rights | [#1339], [#1492] | Ticketed |
| ISL-13 | Waterfront and landmark observations keep their stated position uncertainty in the data. *(§Measurement methods)* | data | [#1336] | Built (#1336: island-landmarks.json `positionUncertaintyM` as stated) |
| ISL-14 | The February 2026 PortMiami drawing is schematic: it supplies terminal names, order and working stage, never geometry. *(§Measurement methods)* | data | [#1495], [#1496], [#1497] | Ticketed |
| ISL-15 | The 10 m vegetation raster is relative vegetation-like cover (crowns and grass mixed): used as a planting density hint per area, not as tree counts or heights; Key Biscayne uses USDA NAIP as a visual reference. *(§Measurement methods)* | data | [#1336], [#1445] | Ticketed (#1336: vegetation-density.json: a 0..1 hint per 64 m cell, labelled crowns and turf mixed; Key Biscayne has no density (NAIP is visual only)) |
| ISL-16 | Miami Beach tree-inventory points (commercial terms unconfirmed) and the 20 county marina inventory points are hints only: no per-tree position/species or county marina position ships; only aggregated density or OSM-mapped features. *(§Reuse)* | rights | [#1336], [#1445], [#1512] | Ticketed (#1336: tree inventory only as a count per cell; no county marina point ships (test)) |
| ISL-17 | Operator maps and photos (ferry, club, port) are factual references with separate rights: no geometry is traced from them and no image ships. *(§Reuse)* | rights | [#1489], [#1491], [#1496], every ticket (rules block) | Ticketed + standing rule |
| ISL-49 | Research controls are compared with the existing placeholder island placements (MI1 CUSP slabs) and unresolved differences recorded before any island detail is added. *(§intro; MIAMI-ISLAND 8b)* | process | [#1336] | Built (#1336: placement diff table in approximations.md: every MI3 land within 0.53 m of its CUSP ring (MI0 simplification), no unresolved differences) |
| ISL-50 | Watson and Virginia Key land include the adjoining causeway fill: the road over fill is built on land, and bridge decks only on the OSM bridge-tagged intervals. *(§Files)* | world | [#1224], [#1227], [#1492], [#1494] | Ticketed |

## `docs/miami-recreation/data/islands/island-bridge-axes.geojson`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-BR-874459 | Venetian Draw West is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485], [#1500] | Ticketed |
| DATA-BR-874460 | Venetian Causeway span 2 of 12 (county bridge 874460) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874461 | Venetian Causeway span 3 of 12 (county bridge 874461) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874463 | Venetian Causeway span 4 of 12 (county bridge 874463) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874465 | Venetian Causeway span 5 of 12 (county bridge 874465) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874466 | Venetian Causeway span 6 of 12 (county bridge 874466) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874471 | Venetian Causeway span 7 of 12 (county bridge 874471) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874472 | Venetian Causeway span 8 of 12 (county bridge 874472) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874481 | Venetian Causeway span 12 of 12 (county bridge 874481) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874477 | Venetian Causeway span 11 of 12 (county bridge 874477) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874473 | Venetian Causeway span 9 of 12 (county bridge 874473) is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-874474 | Venetian Draw East is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1485], [#1500] | Ticketed |
| DATA-BR-874544 | Bear Cut Bridge is built along its axis with its deck profile from the island deck samples. | data | [#1310] | Ticketed |
| DATA-BR-874543 | Rickenbacker east fishing pier is built along its axis with its deck profile from the island deck samples. | data | [#1339], [#1492] | Ticketed |
| DATA-BR-874545 | William Powell Bridge is built along its axis with its deck profile from the island deck samples. | data | [#1231], [#1232], [#1339], [#1492] | Ticketed |
| DATA-BR-palm-link | MacArthur–Palm Island bridge is built along its axis with its deck profile from the island deck samples. | data | [#1339], [#1487] | Ticketed |
| DATA-BR-hibiscus-link | Palm–Hibiscus bridge is built along its axis with its deck profile from the island deck samples. | data | [#1339], [#1488] | Ticketed |
| DATA-BR-star-link | MacArthur–Star Island bridge is built along its axis with its deck profile from the island deck samples. | data | [#1339], [#1486] | Ticketed |
| DATA-BR-terminal-link | MacArthur–Terminal Island connector is built along its axis with its deck profile from the island deck samples. | data | [#1227], [#1339], [#1491] | Ticketed |
| DATA-BR-port-blvd-s | Port Boulevard Bridge south carriageway is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1495] | Ticketed |
| DATA-BR-port-blvd-n | Port Boulevard Bridge north carriageway is built along its axis with its deck profile from the island deck samples. | data | [#1232], [#1339], [#1495] | Ticketed |

## `docs/miami-recreation/data/islands/island-landmark-index.csv`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-ISL-venetian-toll | Venetian toll approach (gateway approach) is built/placed at its indexed point on biscayne-island per its row. | data | [#1336], [#1485] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-belle-park-reference | Belle Isle Park central green (park location) is built/placed at its indexed point on belle-isle per its row. | data | [#1336], [#1484] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-flagler-memorial | Flagler Memorial obelisk (monument base anchor) is built/placed at its indexed point on monument-island per its row. | data | [#1336], [#1486] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-palm-park-reference | Palm Island Park near Fountain Street (park location) is built/placed at its indexed point on palm-island per its row. | data | [#1336], [#1487] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-watson-childrens-museum | Miami Children’s Museum (public landmark) is built/placed at its indexed point on watson-causeway per its row. | data | [#1336], [#1494] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-watson-jungle-island | Jungle Island main visitor area (public attraction) is built/placed at its indexed point on watson-causeway per its row. | data | [#1224], [#1336], [#1494] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-watson-marina-breakwater | Watson Island west marina outer arm (waterfront edge trace) is built/placed at its indexed point on watson-causeway per its row. | data | [#1336], [#1494], [#1512] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-main-marina | Fisher Island main marina basin (visible basin envelope) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1491], [#1512] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-main-marina-center-dock | Fisher Island main marina center spine (visible pier trace) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1491], [#1512] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-mansion-marina | Fisher Island Vanderbilt deep-water marina basin (visible basin envelope) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1491], [#1512] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-vanderbilt-breakwater | Fisher south marina outer arm (visible pier trace) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1491] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-ferry | Fisher Island ferry landing area (ferry landing area) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1491] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-terminal-ferry | Terminal Island ferry staging/landing precinct (ferry precinct) is built/placed at its indexed point on terminal-island per its row. | data | [#1336], [#1491] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-golf | Fisher Island central golf course envelope (visible 2023 recreation envelope) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1489] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-vanderbilt | Vanderbilt Mansion and Beach Club precinct (historic campus locator) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1490] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-fisher-eastern-beach | Fisher Island east sand frontage (image-dated beach frontage) is built/placed at its indexed point on fisher-island per its row. | data | [#1336], [#1489] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-terminal-v | PortMiami Terminal V (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1497] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-terminal-g | PortMiami Terminal G construction site (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1455], [#1497] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-cruise-def | PortMiami cruise terminals D/E/F frontage (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1497] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-terminal-c | PortMiami Terminal C site (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1496] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-terminal-b | PortMiami Terminal B, Pearl of Miami (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1496] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-terminal-a | PortMiami Terminal A, Crown of Miami (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1496] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-terminal-aa | PortMiami Terminal AA, MSC (terminal or port site locator) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1496] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-cruise-north | PortMiami north cruise wharf visual alignment (wharf alignment) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1495], [#1496] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-container-south | PortMiami south cargo crane corridor (cargo wharf/crane corridor) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1498] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-port-container-yard | PortMiami southeast container-yard visual envelope (visible cargo handling envelope) is built/placed at its indexed point on portmiami per its row. | data | [#1336], [#1498] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-virginia-marine-stadium | Miami Marine Stadium (historic structure) is built/placed at its indexed point on virginia-key per its row. | data | [#1310], [#1336], [#1493] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-virginia-historic-beach | Historic Virginia Key Beach Park (historic park locator) is built/placed at its indexed point on virginia-key per its row. | data | [#1310], [#1336], [#1492] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-virginia-seaquarium | Former Miami Seaquarium (legacy site locator) is built/placed at its indexed point on virginia-key per its row. | data | [#1310], [#1336], [#1493] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-key-crandon-marina | Crandon Marina (visible marina envelope) is built/placed at its indexed point on key-biscayne per its row. | data | [#1310], [#1336] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-key-crandon-tennis | Crandon Park Tennis Center (sports landmark) is built/placed at its indexed point on key-biscayne per its row. | data | [#1310], [#1336] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-key-crandon-golf | Crandon Golf setting (managed landscape) is built/placed at its indexed point on key-biscayne per its row. | data | [#1310], [#1336] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-key-no-name-harbor | No Name Harbor (visible harbor envelope) is built/placed at its indexed point on key-biscayne per its row. | data | [#1310], [#1336] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |
| DATA-ISL-cape-florida-light | Cape Florida Lighthouse (published landmark point) is built/placed at its indexed point on key-biscayne per its row. | data | [#1310], [#1336] | Ticketed (#1336: the control row in `island-landmarks.json` (site, stated uncertainty, source, sea position)) |

## `docs/miami-recreation/data/islands/island-terrain-summary.csv`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-ISL-key-biscayne | Key Biscayne is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-biscayne-4m.tif), per its terrain row. | data | [#1305], [#1310], [#1335], [#1338] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-virginia-key | Virginia Key and Rickenbacker fill is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-virginia-4m.tif), per its terrain row. | data | [#1305], [#1310], [#1335], [#1338], [#1492], [#1493] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-fisher-island | Fisher Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1303], [#1335], [#1338], [#1489], [#1490], [#1491] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-brickell-key | Brickell Key is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1219], [#1298], [#1335], [#1338], [#1467] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-terminal-island | Terminal Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1335], [#1338], [#1491] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-star-island | Star Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1304], [#1335], [#1338], [#1486] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-portmiami | PortMiami (Dodge/Lummus) is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1309], [#1335], [#1338], [#1495], [#1496], [#1497], [#1498] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-palm-island | Palm Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1304], [#1335], [#1338], [#1487] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-hibiscus-island | Hibiscus Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1304], [#1335], [#1338], [#1488] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-monument-island | Monument Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1335], [#1338], [#1486] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-watson-causeway | Watson Island / MacArthur fill is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-central-4m.tif), per its terrain row. | data | [#1224], [#1227], [#1335], [#1338], [#1494] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-biscayne-island | Biscayne Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-venetian-4m.tif), per its terrain row. | data | [#1302], [#1335], [#1338], [#1482] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-san-marco | San Marco Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-venetian-4m.tif), per its terrain row. | data | [#1302], [#1335], [#1338], [#1482] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-belle-isle | Belle Isle is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-venetian-4m.tif), per its terrain row. | data | [#1302], [#1335], [#1338], [#1484] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-san-marino | San Marino Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-venetian-4m.tif), per its terrain row. | data | [#1302], [#1335], [#1338], [#1483] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-rivo-alto | Rivo Alto Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-venetian-4m.tif), per its terrain row. | data | [#1302], [#1335], [#1338], [#1484] | Ticketed (#1335: buildings tagged with the island) |
| DATA-ISL-di-lido | Di Lido Island is real `Land` from its CUSP outline with ground from its 4 m DEM (terrain-venetian-4m.tif), per its terrain row. | data | [#1302], [#1335], [#1338], [#1483] | Ticketed (#1335: buildings tagged with the island) |

## `docs/miami-recreation/data/islands/requirements.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| ISL-18 | The 17 island land polygons keep their connected fills and inland water holes, and narrow cuts and marina mouths stay open after simplification. *(§Placement checks 1)* | world | [#1336], [#1467], [#1482], [#1483], [#1484], [#1486], [#1487], [#1488], [#1489], [#1492], [#1494], [#1495] | Ticketed (#1336: islands.json outlines are the CUSP vertices unsimplified: holes and openings identical to the source (test)) |
| ISL-19 | Low relief preserved: Venetian chain medians 0.92–1.59 m NAVD88 with island P95 at most 2.29 m; Palm 1.07, Hibiscus 1.41, Star 1.57, Fisher 1.92, PortMiami 2.61, Key Biscayne 1.11 m medians; Brickell Key and Virginia Key keep their extra relief. *(§Placement checks 2)* | test | [#1338] | Ticketed |
| ISL-20 | One Venetian Causeway threads all six islands from Biscayne Island to Belle Isle in the west–east order of the county March 2026 map, with all 12 alignments. *(§Placement checks 3)* | world | [#1485] | Ticketed |
| ISL-21 | Venetian bridge 1 (west, sampled to 6.25 m NAVD88) and bridge 10 (east draw, 3.95 m) are bascules on the drawbridge system; bridges 2–9 and 11–12 are fixed low spans around 1.8–2.1 m NAVD88; the profiles stay distinct. *(§Placement checks 3)* | world | [#1485], [#1500] | Ticketed |
| ISL-22 | The causeway is built at its 2021 measured state; the county's planned widening and raising is a separate future appearance and its planned elevations never replace the sampled ones. *(§Placement checks 3)* | data | [#1485] | Ticketed |
| ISL-23 | Before homes are adjusted, the six Venetian outlines and all crossings are overlaid against the research controls and bridge 10 is checked against bridge 1 and the low fixed spans. *(§Verify against the build)* | process | [#1302], [#1482], [#1483], [#1484], [#1485] | Ticketed |
| ISL-24 | MacArthur connects to Palm, Palm connects to Hibiscus (the connector enters Hibiscus from the south), and Star has its own short access bridge; no road joins Star to Palm or Hibiscus. *(§Placement checks 4)* | world | [#1304], [#1336], [#1486], [#1487], [#1488] | Ticketed (#1336: connectivity facts tested on streets.json connectors) |
| ISL-25 | The two mainland-to-port Port Boulevard road decks (about 23.3 m NAVD88) and the separate PortMiami tunnel via Watson Island are kept distinct; the tunnel portal district and the port bridge approach are separate. *(§Placement checks 4)* | world | [#1232], [#1494], [#1495] | Ticketed |
| ISL-26 | Fisher Island has no road or bridge link: the ferry crosses between Terminal Island and Fisher's northern landing and that water gap stays open. *(§Placement checks 4)* | world | [#1336], [#1489], [#1491] | Ticketed (#1336: Fisher roads are their own component; no street spans Fisher and Terminal Island (test); islands.json `access` ferry-only) |
| ISL-27 | Significant roofs and landmarks are dated: the 2021 LiDAR describes the roof then, the 2023 aerial the form then, and 2026 project sources later construction, replacement and closures; the source era is checked before replacing a plausible structure. *(§Placement checks 5)* | process | [#1335], every ticket (rules block) | Ticketed + standing rule (#1335: post-2021 island footprints reviewed and listed) |
| ISL-28 | Biscayne Island reads as a long, shallow east–west island with the west toll approach and a blockier south-side edge against small bay-facing houses; San Marco reads as an east–west oval with short looping drives and waterfront lots. *(§What makes each area recognizable)* | visual | [#1482] | Ticketed |
| ISL-29 | San Marino, Di Lido and Rivo Alto read as narrow north–south islands with cul-de-sac loops, pale and terracotta roofs among dark trees, edge docks and scattered pools; Di Lido projects farthest north and south. *(§What makes each area recognizable)* | visual | [#1483], [#1484] | Ticketed |
| ISL-30 | Belle Isle is wider, with large perimeter buildings around a green central park. *(§What makes each area recognizable)* | visual | [#1484] | Ticketed |
| ISL-31 | Palm and Hibiscus are long, roughly parallel islands with close-spaced homes and lots projecting toward docks; Star has larger lots, broad lawns and heavy canopy. *(§What makes each area recognizable)* | visual | [#1486], [#1487], [#1488] | Ticketed |
| ISL-32 | Monument Island is a small planted island with a pale central obelisk and no roadway; the Flagler Memorial is built to the current city figure 97 ft / 29.6 m, the 2011 figure 110 ft / 33.5 m is recorded as a discrepancy, and county part 69 (the low base) is not used. *(§What makes each area recognizable)* | visual | [#1486] | Ticketed |
| ISL-33 | Fisher reads as a central golf clearing with dark ponds (2025 renovation), pale stucco and red-tile perimeter clusters, a narrow eastern beach with short groynes, an inset west marina, a distinct south deep-water basin and the Vanderbilt club precinct. *(§What makes each area recognizable)* | visual | [#1489], [#1490], [#1491] | Ticketed |
| ISL-34 | Both Fisher marina openings (the inset west marina and the south deep-water Vanderbilt basin) stay open and navigable, and Terminal Island's north ferry area and working waterfront stay distinct. *(§Verify against the build)* | world | [#1491] | Ticketed |
| ISL-35 | PortMiami keeps the northern cruise quay with broad white/silver terminals distinct from the southern container yards and tall ship-to-shore cranes. *(§What makes each area recognizable)* | visual | [#1309], [#1496], [#1497], [#1498] | Ticketed |
| ISL-36 | Terminal B has a curved shell, Terminal A twin peaks, and Terminal AA anchors the east end with its own garage. *(§What makes each area recognizable)* | visual | [#1496], [#1549] | Ticketed |
| ISL-37 | Terminal G is under construction (county forecasts FY 2027) and AA opened in 2025: both finished footprints are verified against contemporary evidence, not the 2023 imagery alone. *(§What makes each area recognizable)* | data | [#1347], [#1496], [#1497] | Ticketed |
| ISL-38 | Watson: low attraction buildings, causeway ramps and marinas; the Children's Museum sits south of the main highway and Jungle Island north of it. *(§What makes each area recognizable)* | visual | [#1494] | Ticketed |
| ISL-39 | Brickell Key reads as a dense ring of pale/glazed towers around landscaped interior space, reached by the curved bridge on its west side. *(§What makes each area recognizable)* | visual | [#1230], [#1467] | Ticketed |
| ISL-40 | The former Mandarin Oriental (demolished April 2026) is a cleared lot: its older roof and footprint are legacy data and the two-tower replacement stays a separate appearance decision. *(§What makes each area recognizable)* | data | [#1298], [#1467] | Ticketed |
| ISL-41 | Virginia Key keeps its large mangrove masses, the long sheltered Marine Stadium basin and the low causeway between wooded areas. *(§What makes each area recognizable)* | visual | [#1492], [#1493] | Ticketed |
| ISL-42 | Miami Marine Stadium is a freestanding folded concrete canopy facing the basin: grandstand 99.36 × 38.40 m, eight folded roof modules, 19.81 m cantilever. *(§What makes each area recognizable)* | visual | [#1493] | Ticketed |
| ISL-43 | The former Seaquarium is closed to the public (October 2025) with proposed redevelopment: status fact and appearance choice kept separate. *(§What makes each area recognizable)* | data | [#1310], [#1493] | Ticketed |
| ISL-44 | Historic Virginia Key Beach Park includes the carousel and the miniature railway. *(§What makes each area recognizable)* | visual | [#1492] | Ticketed |
| ISL-45 | Key Biscayne (Crandon Marina past Bear Cut, village low houses and canals, taller Atlantic blocks, Cape peninsula, No Name Harbor, Cape Florida Light) is reference for future scope unless inside the area; if the Light is shown, it keeps both heights (USCG 95 ft / 28.96 m and LiDAR 30.83 m above the 1.06 m local ground, 31.89 m NAVD88). *(§What makes each area recognizable)* | process | [#1305], [#1310] | Ticketed |
| ISL-46 | Comparison views are made from the bay at Palm/Hibiscus/Star and Monument, across Government Cut from the port to Fisher, and at Cape Florida if in scope. *(§Verify against the build)* | process | [#1303], [#1304], [#1309], [#1486], [#1491], [#1495], [#1547] | Ticketed |
| ISL-47 | Footprint and roof controls are compared on Belle Isle, Brickell Key, Fisher's perimeter and Key Biscayne, and recent port terminals and cleared sites are reviewed before an old polygon is accepted. *(§Verify against the build)* | test | [#1335] | Built (#1335, PR awaiting the owner: Belle Isle, Brickell Key, Fisher perimeter, Key Biscayne compared; Terminal AA/G and the Mandarin site reviewed) |
| ISL-48 | Uncertainty stays visible in the register for deck undersides, pile placement, dock heights, surveyed seawall tops, bathymetry, private-tree heights and unverified current landmark footprints. *(§Verify against the build)* | process | every ticket (rules block) | Standing rule (every ticket) |
| ISL-51 | Areas outside the research coverage keep the placeholder (CUSP slab) treatment until source controls exist. *(§Placement checks; MIAMI-ISLAND 8b)* | process | [#1302], [#1303], [#1304], [#1305], [#1309], [#1310] | Ticketed |

## `assets/miami/landmarks.json`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-LM-clevelander | Clevelander South Beach (The Brooklyner) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1235], [#1320] | Ticketed |
| DATA-LM-breakwater | Hotel Breakwater (The Breakwaiter) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1236] | Ticketed |
| DATA-LM-colony | Colony Hotel (The Coloni) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1237] | Ticketed |
| DATA-LM-carlyle | The Carlyle (The Carlysle) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1255] | Ticketed |
| DATA-LM-cardozo | Cardozo Hotel (The Cardoza) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1238] | Ticketed |
| DATA-LM-avalon | Avalon Hotel (The Avalone) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1242] | Ticketed |
| DATA-LM-victor | Hotel Victor (Hotel Vector) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1252] | Ticketed |
| DATA-LM-essex-house | Essex House Hotel (Essix House) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1258] | Ticketed |
| DATA-LM-casa-casuarina | Villa Casa Casuarina (Casa Casualina) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1251] | Ticketed |
| DATA-LM-tides | Tides Hotel (The Tydes) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1253] | Ticketed |
| DATA-LM-park-central | Park Central Hotel (Park Centrale) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1240], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-leslie | Leslie Hotel (The Lesley) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1254] | Ticketed |
| DATA-LM-delano | Delano Miami Beach (The Delayno) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1263], [#1333], [#1528] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-national | National Hotel (The Nationale) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1262], [#1528] | Ticketed |
| DATA-LM-raleigh | Raleigh Hotel (The Rally) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1264], [#1528] | Ticketed |
| DATA-LM-webster | The Webster (The Wobster) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1260] | Ticketed |
| DATA-LM-kent | Kent Hotel (The Kent (name pending)) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1261] | Ticketed |
| DATA-LM-marlin | Marlin Hotel (The Marlon) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1259] | Ticketed |
| DATA-LM-beacon | Beacon Hotel (The Deacon) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1243] | Ticketed |
| DATA-LM-congress | Congress Hotel (The Congrats) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1250], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-mangos | Mango's Tropical Cafe (Mangle's Tropical Cafe) is built/placed per its data row (footprint, height, facade record). | data | [#1247], [#1265], [#1316] | Ticketed |
| DATA-LM-m2 | M2 Miami (M3), open in 2026, has its street front (lit at night) and venue built per its landmark and nightlife rows. | data | [#1317], [#1334], [#1552] | Ticketed |
| DATA-LM-twist | Twist South Beach (Twirl), open in 2026, has its street front (lit at night) and venue built per its landmark and nightlife rows. | data | [#1318], [#1334], [#1552] | Ticketed |
| DATA-LM-palace | Palace Bar & Restaurant (The Palais) is built/placed per its data row (footprint, height, facade record). | data | [#1250], [#1265] | Ticketed |
| DATA-LM-kill-your-idol | Kill Your Idol (Kill Your Idle) is built/placed per its data row (footprint, height, facade record). | data | [#1274], [#1319] | Ticketed |
| DATA-LM-lost-weekend | Lost Weekend (Lost Weakend) is built/placed per its data row (footprint, height, facade record). | data | [#1274], [#1527] | Ticketed |
| DATA-LM-clevelander-beach-club | Clevelander Beach Club (The Brooklyner pool deck) is built/placed per its data row (footprint, height, facade record). | data | [#1235], [#1320] | Ticketed |
| DATA-LM-club-deuce | Mac's Club Deuce, open in 2026, has its street front (lit at night) and venue built per its landmark and nightlife rows. | data | [#1334], [#1527] | Ticketed |
| DATA-LM-abbey-brewing | The Abbey Brewing Company, open in 2026, has its street front (lit at night) and venue built per its landmark and nightlife rows. | data | [#1334], [#1356], [#1378], [#1382], [#1527] | Ticketed |
| DATA-LM-bodega-south-beach | Bodega Taqueria y Tequila South Beach, open in 2026, has its street front (lit at night) and venue built per its landmark and nightlife rows. | data | [#1334], [#1356], [#1382], [#1527] | Ticketed |
| DATA-LM-miami-tower | Miami Tower (former Bank of America Tower) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1280] | Ticketed |
| DATA-LM-southeast-financial-center | Southeast Financial Center is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1281] | Ticketed |
| DATA-LM-wells-fargo-center | Wells Fargo Center (Met 2) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1459] | Ticketed |
| DATA-LM-four-seasons | Four Seasons Hotel Miami is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1282] | Ticketed |
| DATA-LM-panorama-tower | Panorama Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1283] | Ticketed |
| DATA-LM-brickell-city-centre | Brickell City Centre (complex) is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1284] | Ticketed |
| DATA-LM-brickell-city-centre-north-squared | Brickell City Centre North Squared stays unbuilt: its site is left as it stands in 2026, per status2026 proposed and the facades-v3 appearance omit_proposed. *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1386] | Ticketed |
| DATA-LM-brickell-city-centre-rise | Brickell City Centre Rise is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1284] | Ticketed |
| DATA-LM-brickell-city-centre-east | Brickell City Centre EAST Miami is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1284] | Ticketed |
| DATA-LM-brickell-city-centre-reach | Brickell City Centre Reach is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1284] | Ticketed |
| DATA-LM-paramount-worldcenter | Paramount Miami Worldcenter is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-okan-tower | Okan Tower is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1291], [#1294] | Ticketed |
| DATA-LM-aston-martin-residences | Aston Martin Residences is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1458] | Ticketed |
| DATA-LM-one-thousand-museum | One Thousand Museum is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-brickell-flatiron | Brickell Flatiron is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1462] | Ticketed |
| DATA-LM-830-brickell | 830 Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1461] | Ticketed |
| DATA-LM-freedom-tower | Freedom Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1299], [#1469] | Ticketed |
| DATA-LM-sls-lux-brickell | SLS Lux Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1461] | Ticketed |
| DATA-LM-echo-brickell | Echo Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-infinity-at-brickell | Infinity at Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-1450-brickell | 1450 Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-jade-at-brickell-bay | Jade at Brickell Bay is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-icon-brickell-north-tower | Icon Brickell North Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1285], [#1467] | Ticketed |
| DATA-LM-icon-brickell-south-tower | Icon Brickell South Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1285], [#1467] | Ticketed |
| DATA-LM-icon-brickell-viceroy | Icon Brickell Viceroy / W Miami is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1285], [#1467] | Ticketed |
| DATA-LM-cipriani | Cipriani Residences Miami is built at its dated 2026 stage per its data row (status2026 structurally_topped_out; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1289], [#1294] | Ticketed |
| DATA-LM-waldorf-astoria | Waldorf Astoria Hotel and Residences Miami is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1288], [#1294] | Ticketed |
| DATA-LM-1428-brickell | The Residences at 1428 Brickell is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1292], [#1294] | Ticketed |
| DATA-LM-baccarat | Baccarat Residences Miami is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1290], [#1294] | Ticketed |
| DATA-LM-mercedes-benz-places | Mercedes-Benz Places is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1293], [#1294] | Ticketed |
| DATA-LM-santander-tower | Santander Tower is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1452] | Ticketed |
| DATA-LM-marquis | Marquis is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-e11even-hotel | E11EVEN Club Hotel & Residences is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-e11even-beyond | E11EVEN Club Residences Beyond is built at its dated 2026 stage per its data row (status2026 under_construction_status_detail_pending; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1453] | Ticketed |
| DATA-LM-legacy-hotels-and-residences | Legacy Hotels & Residences is built at its dated 2026 stage per its data row (status2026 construction_progress_unconfirmed; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1453] | Ticketed |
| DATA-LM-900-biscayne-bay | 900 Biscayne Bay is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-miami-river-phase-1 | Miami River Phase 1 is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1460] | Ticketed |
| DATA-LM-mint-at-riverfront | Mint at Riverfront is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1460] | Ticketed |
| DATA-LM-marina-blue | Marina Blue is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-una-residences | Una Residences is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-plaza-on-brickell-tower-i | Plaza on Brickell Tower I is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1462] | Ticketed |
| DATA-LM-epic-residences | Epic Residences & Hotel is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1458] | Ticketed |
| DATA-LM-sls-brickell | SLS Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-natiivo | Natiivo is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-downtown-6th | Downtown 6th is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1453] | Ticketed |
| DATA-LM-lofty-brickell | LOFTY Brickell is built at its dated 2026 stage per its data row (status2026 under_construction; appearance kept separate from status and measured height). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1452] | Ticketed |
| DATA-LM-elser-hotel-and-residences | The Elser Hotel & Residences is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-downtown-1st | Downtown 1st is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1459] | Ticketed |
| DATA-LM-miami-world-towers-1 | Miami World Towers 1 is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-50-biscayne | 50 Biscayne is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1458] | Ticketed |
| DATA-LM-solitair-brickell | Solitair Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1461] | Ticketed |
| DATA-LM-brickell-heights-north-tower | Brickell Heights North Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1461] | Ticketed |
| DATA-LM-1010-brickell | 1010 Brickell is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1462] | Ticketed |
| DATA-LM-vizcayne-north-tower | Vizcayne, North Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1458] | Ticketed |
| DATA-LM-vizcayne-south-tower | Vizcayne, South Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1458] | Ticketed |
| DATA-LM-avant-at-met-square | Avant at Met Square is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1458] | Ticketed |
| DATA-LM-ten-museum-park | Ten Museum Park is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1456] | Ticketed |
| DATA-LM-brickell-heights-south-tower | Brickell Heights South Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1461] | Ticketed |
| DATA-LM-plaza-on-brickell-tower-ii | Plaza on Brickell Tower II is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1462] | Ticketed |
| DATA-LM-santa-maria | Santa Maria is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-ivy | The Ivy is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1460] | Ticketed |
| DATA-LM-stephen-p-clark-center | Stephen P. Clark Center is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1464] | Ticketed |
| DATA-LM-brickellhouse | BrickellHouse is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1463] | Ticketed |
| DATA-LM-parkline-south | Parkline South is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-met-2-marriott-marquis | Met 2 Marriott Marquis is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1459] | Ticketed |
| DATA-LM-wind | Wind is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1460] | Ticketed |
| DATA-LM-downtown-5th-east-tower | Downtown 5th East Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-downtown-5th-west-tower | Downtown 5th West Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-avenue-brickell-tower | Avenue Brickell Tower is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1462] | Ticketed |
| DATA-LM-bezel-at-miami-worldcenter | BEZEL at Miami Worldcenter is built/placed per its data row (footprint, height, facade record). *(+ handoff-2/facades/landmark-facades-v3.csv (branch codex/miami-specs-2))* | data | [#1295], [#1457] | Ticketed |
| DATA-LM-mandarin-oriental-miami | Mandarin Oriental Miami (former hotel) is shown as a cleared, fenced lot (appearance cleared-lot), with status2026 demolished kept in the data. | data | [#1298], [#1467] | Ticketed |

## `handoff-2/README.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-2 | Brickell Key and Watson Island use features-v2.geojson (and notes-v2); the six other island groups use features.geojson. *(§Files and sources)* | data | [#1335], [#1467], [#1494] | Ticketed (#1335: Brickell Key and Watson read from features-v2.geojson) |
| H2-3 | Handoff-2 README's z formula omits "− N"; the baseline z = 2851015.7623790684 − N governs, and handoff-2 GeoTIFFs use EPSG:26917 on a 4 m lattice aligned to the origin. *(§Frame and provenance)* | data | [#1335], [#1338] | Ticketed (#1335: z = 2851015.7623790684 − N tested against the packet controls) |
| H2-4 | Every row keeps its basis (measured/published/estimated) and confidence (high/med/low); an empty value is a gap, not a zero. *(§Frame and provenance)* | data | [#1332], [#1335], [#1339], [#1340], [#1341] | Ticketed (#1341: every waterfront edge and structure keeps basis and confidence; unknown crests and decks are null with their basis; #1335: island buildings keep source and confidence; a missing ground is null (test)) |
| H2-5 | OSM-derived handoff-2 geometry is ODbL 1.0 credited to © OpenStreetMap contributors: each new derived file in assets/miami (islands, landmark footprints, nightlife, crossings, street furniture, seawalls) is listed in CREDITS.md as an ODbL database, native-OSM extracts (Key Biscayne, south Virginia Key) are credited with their extract date, and `pnpm assets:credits` is re-run. *(§Frame and provenance)* | rights | [#1333], [#1334], [#1335], [#1336], [#1339], [#1340], [#1341], [#1558] | Ticketed (#1341: waterfront.json listed in CREDITS.md as an ODbL database, native-OSM extract dated; NOAA 2023 orthophoto in the in-game credits; #1335: buildings.json and buildings-beyond.json in CREDITS.md and the in-game map credits, native extract dated) (#1333: the landmark footprint links of `landmarks.json` and `sb-landmarks.json` in CREDITS.md and the in-game map credits; #1334: nightlife.json listed in CREDITS.md and the in-game map-data credits as part of the ODbL database) (#1336: islands.json, island-streets.json, island-features.json, island-landmarks.json, vegetation-density.json in CREDITS.md and the in-game map-data credits) |
| H2-6 | Rows marked county_reference_only (origin evidence, context links, the 20 fallback deck observations) keep that flag; only their NOAA elevations and OSM-span positions are used, never a county position. *(§Frame and provenance)* | rights | [#1332], [#1339] | Ticketed |
| H2-7 | Landmark ids match MI0 where a baseline entry exists (no orphan facade or photo rows). *(§Files and sources)* | test | [#1332] | Ticketed |
| H2-8 | Facade colours are illustrative swatches, gross floor pitches (height ÷ floors, all 94) and the 9 podium heights are estimates: flagged and in the register. *(§Files and sources)* | data | [#1332] | Ticketed |
| H2-9 | Construction observations and proposed game appearances stay independent of each other. *(§Files and sources)* | test | [#1192], [#1332] | Ticketed |
| H2-10 | landmarks-southbeach-additions.csv keeps the pinned header; Park Central, Delano and Congress rows supplement existing landmarks, the other 28 expand the roster. *(§Files and sources)* | data | [#1333] | Built (#1333: `codex_sb_landmarks.py` reads the pinned header; the three supplements update their rows, 28 rows added or filled) |
| H2-28 | Key Biscayne and southern Virginia Key use native OSM: building relations without simple closed ways may be missing, so multipolygon relations are included (or traced by D2c) and only mapped docks are claimed. *(§Files and sources)* | data | [#1335], [#1337] | Ticketed (#1335: 11 OSM building relations from Overture in buildings-beyond.json; unmapped buildings are #1337's) |
| H2-36 | The handoff-2 data pin (branch codex/miami-specs-2 commit) is recorded as a new pin in docs/MIAMI-ISLAND.md section 2 and the section 8b rows updated when the first ingest lands. *(§intro)* | process | [#1215], [#1332] | Ticketed |
| H2-37 | Remaining highest-impact gaps stay ticketed: continuous surveyed crests and true grade breaks (G1), bathymetry (G2), photo gaps (G3), updated port geometry (G5); podium surveys and stepbacks stay register estimates. *(§Files and sources)* | process | [#1343], [#1344], [#1345], [#1347], every ticket (rules block) | Ticketed + standing rule |

## `handoff-2/REPORT.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-1 | The current facade and photo registers are the -v3 pair used together (landmark-facades-v3.csv, 118 rows; landmark-photos-v3.csv, 159 rows); unversioned and -v2 files are superseded checkpoints. Data lives under docs/miami-recreation/handoff-2/ (REPORT.md), not docs/miami-recreation/data/HANDOFF-2-REPORT.md. *(§intro; handoff-2/README.md §Files and sources)* | data | [#1215], [#1332] | Ticketed |
| H2-11 | Park Central 22.23 m (OSM way 255394411), Delano 46.01 m main mass (way 263592326) and Congress 12.00 m (way 380875534), all NOAA 2021 above ground, are spot-checked within 0.5 m and used by their hero tickets. *(§Facades and landmarks)* | test | [#1240], [#1250], [#1263], [#1333] | Ticketed (#1333: spot-checked within 0.5 m (lidar-2021); the hero tickets build to them) |
| H2-12 | The 15 unresolved South Beach matches (Netherland, Fillmore, Española Way east block, Post Office, Ocean Rescue HQ, ten lifeguard stations) are matched from OSM or flagged; lifeguard stations are points. *(§Facade and landmark gaps)* | data | [#1333] | Built (#1333: Netherland, Fillmore, Post Office on OSM footprints by address; Española Way lists 6 footprints; Ocean Rescue HQ a LiDAR roof point; the ten stations OSM stand points (`docs/miami/approximations.md`)) |
| H2-13 | The 18 mainland towers without licensed photos (North Squared, Okan, 1428 Brickell, Baccarat, Mercedes-Benz Places, Santander, E11EVEN Hotel and Beyond, Legacy, Miami River Phase 1, Una, Downtown 6th, LOFTY, Miami World Towers 1, Avant, Parkline South, Downtown 5th East and West) stay listed as photo gaps. *(§Facade and landmark gaps)* | process | [#1345] | Ticketed |
| H2-14 | Most towers lack street-level and night references (only 9 entries have a night reference): night comparison views wait on licensed night photos for hero and TG towers lacking one. *(§Facades and landmarks)* | process | [#1345] | Ticketed |
| H2-15 | Shelborne and the Raleigh are north of the pilot boundary and come from OSM footprints. *(§Facade and landmark gaps)* | data | [#1264], [#1427] | Ticketed |
| H2-16 | Nightlife: 16 Brickell/Downtown rows (14 open, 1 closed, 1 unverified); a 2026 licence alone leaves operation unverified (Better Days front only); closed venues never placed as open. *(§Nightlife)* | data | [#1323], [#1334], [#1524] | Ticketed |
| H2-17 | Hotel podium terraces and street-level pool bars keep their own level (the Clevelander pool is street level); Medium Cool keeps both its old (closed) and current address. *(§Nightlife)* | data | [#1320], [#1334], [#1529] | Ticketed |
| H2-18 | Port ship centerlines are four dated 2023 examples of berth orientation, not typical 2026 occupancy; ship placement is an estimate in the register. *(§Islands and crossings)* | data | [#1499] | Ticketed |
| H2-19 | Terminal and crane positions are dated imagery controls; new terminal changes and 2026 occupancy are open (G5) and flagged until then. *(§Islands and crossings)* | data | [#1347], [#1495], [#1496], [#1498] | Ticketed |
| H2-20 | causeways.geojson has 224 OSM road segments and 46 bridge-tagged intervals on eight corridors; OSM may split one physical bridge into several intervals, which are merged into physical structures for profiles and piers. *(§Islands and crossings)* | data | [#1339] | Ticketed |
| H2-21 | Deck profiles use the 538 samples (518 on OSM axes, 20 NOAA fallbacks re-stationed) within 0.3 m. *(§Islands and crossings)* | test | [#1339] | Ticketed |
| H2-22 | Actual vertical ramp transitions are open: the 62 estimated outer approach controls (and 78 ends with a nearby measured return) are used as flagged estimates. *(§Islands and crossings)* | data | [#1227], [#1228], [#1230], [#1232], [#1339] | Ticketed |
| H2-23 | Bridge lane counts: 64 published (FHWA where a directional record is associated), 8 estimated and 20 open; open ones fall back to OSM lanes and are flagged. *(§Islands and crossings)* | data | [#1339], [#1450] | Ticketed |
| H2-24 | Seven mapped bridge intervals lack accepted deck samples, the Terminal Island approach has none, and the western Rickenbacker approaches need survey: their decks are interpolated and flagged, not reported as measured. *(§Islands and crossings)* | data | [#1339] | Ticketed |
| H2-25 | The 4 m grids are bare earth: bridges and other above-ground features take deck and edge-surface controls, never the DEM. *(§Ground and street detail)* | world | [#1338] | Ticketed |
| H2-26 | Seawall data (10 published path lines, 1 mapped seawall, 4 estimated hard edges, 1 measured edge top, 4 DEM ground controls) is typed per edge with crest and basis; unmeasured crests are flagged estimates. *(§Ground and street detail)* | data | [#1341] | Ticketed (data part built: #1341 waterfront.json types every edge with crest and basis; unmeasured crests flagged estimates) |
| H2-27 | Street furniture: 114 mapped bus stops and 22 mapped lamps keep their positions; 15 estimated streetscape rows and all scatter/dimension values stay flagged; lamp heights and sidewalk/palm spacing are open. *(§Ground and street detail)* | data | [#1340] | Ticketed (data part built: #1340 street-furniture.json keeps the 136 mapped points, flags every estimate, lamp heights open) |

## `handoff-2/crossings/causeways.geojson`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-BR-macarthur-causeway | MacArthur Causeway: every road alignment (24) and bridge span (9) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1227], [#1339] | Ticketed |
| DATA-BR-south-miami-avenue | South Miami Avenue bridges: every road alignment (17) and bridge span (8) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1228], [#1339] | Ticketed |
| DATA-BR-brickell-avenue | Brickell Avenue Bridge: every road alignment (8) and bridge span (1) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1229], [#1339], [#1500] | Ticketed |
| DATA-BR-brickell-key-drive | Brickell Key Drive bridge: every road alignment (8) and bridge span (2) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1230], [#1339], [#1467] | Ticketed |
| DATA-BR-venetian-causeway | Venetian Causeway: every road alignment (58) and bridge span (12) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1231], [#1232], [#1339], [#1485] | Ticketed |
| DATA-BR-rickenbacker-causeway | Rickenbacker Causeway: every road alignment (68) and bridge span (6) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1231], [#1232], [#1310], [#1339], [#1492] | Ticketed |
| DATA-BR-port-boulevard | Port Boulevard Bridge: every road alignment (24) and bridge span (5) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1232], [#1339], [#1495] | Ticketed |
| DATA-BR-island-spurs | Island spurs (Fountain Street, Star Island Drive, Terminal Island): every road alignment (17) and bridge span (3) in the crossings corridor is built with its lanes, one-way and deck heights per its rows. *((branch codex/miami-specs-2))* | data | [#1339], [#1486], [#1487], [#1488], [#1491] | Ticketed |

## `handoff-2/facades/landmark-facades-v3.csv`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-LM-crescent | Crescent Hotel is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1425] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-waldorf-towers | Waldorf Towers Hotel (Wallsdorf Towers) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1246], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-edison | Edison Hotel (The Addison) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1248], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-netherland | Netherland Condominium is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1426] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-shelborne | Shelborne South Beach is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1427], [#1528] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-sagamore | Sagamore Hotel is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1428], [#1528] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-wolfsonian | The Wolfsonian–FIU (The Wolfsonia) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1270], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-lincoln-theatre | Lincoln Theatre is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1429], [#1438] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-fillmore | Fillmore Miami Beach at the Jackie Gleason Theater is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1430] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-espanola-way | Española Way east block ensemble (Espanola Way) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1274], [#1332], [#1333] | Ticketed (#1333: data row: footprint list) |
| DATA-LM-hispaniola | Hispaniola Apartments is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1431] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-majestic | Majestic Hotel (The Majestique) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1241], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-pelican | Pelican Hotel (The Pelicano) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1245], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-tiffany | Tiffany Hotel (The Tiffeny) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1257], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-winter-haven | Winter Haven Hotel (Winter Heaven) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1256], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-deco-welcome-center | Art Deco Welcome Center (Deco Welcome Center) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1249], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-miami-beach-post-office | Miami Beach Main Post Office (Miami Beach Post Office) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1272], [#1332], [#1333] | Ticketed (#1333: data row: footprint, LiDAR roof, name) |
| DATA-LM-ocean-rescue-hq | Miami Beach Ocean Rescue Headquarters (Ocean Rescue HQ) is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: LiDAR roof point) |
| DATA-LM-lifeguard-5th | 5th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-6th | 6th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-8th | 8th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-10th | 10th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-12th | 12th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-13th | 13th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-14th | 14th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-15th | 15th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-lincoln | Lincoln Road Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |
| DATA-LM-lifeguard-17th | 17th Street Lifeguard Tower is built/placed per its data row (footprint, height, facade record). *((branch codex/miami-specs-2))* | data | [#1332], [#1333], [#1447] | Built (#1447, PR awaiting the owner: `stations.ts`, `stations-view.ts`, `rescue-hq-view.ts`; `stations.test.ts`) (#1333: data row: point site, no footprint) |

## `handoff-2/islands/brickell-key/notes-v2.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-35 | Brickell Key uses the 24 MI0 footprints within the NOAA outline; 2021 waterfront elevations are replaced only with newer evidence. | data | [#1467] | Ticketed |

## `handoff-2/islands/dodge-island-portmiami/notes.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-29 | Dodge and Lummus are one land mass from the shared NOAA port polygon. | world | [#1495] | Ticketed |

## `handoff-2/islands/fisher-island/notes.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-30 | Fisher main and Vanderbilt basin traces come from 2023 imagery; docking details and wall crests are unverified and flagged. | data | [#1341], [#1491] | Ticketed (data part built: #1341 carries the Fisher basin and dock traces as low-confidence, unverified structures) |

## `handoff-2/islands/star-palm-hibiscus/notes.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-31 | Marina, pier and shore-wall mapping on Star/Palm/Hibiscus is partial; wall crests and private dock elevations are flagged estimates. | data | [#1341], [#1486], [#1487], [#1488] | Ticketed (data part built: #1341 carries the Star/Palm/Hibiscus piers and walls; crests flagged, dock elevations open) |

## `handoff-2/islands/venetian-islands/notes.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-32 | Drawbridge positions and the current replacement work need an epoch-specific check (2021 state vs 2026 works) before the Venetian bridges are built. | data | [#1485] | Ticketed |

## `handoff-2/islands/watson-island/notes-v2.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-33 | The X44 seaplane base uses the corrected FAA reference point and the published waterway dimensions in features-v2; the floating aviation dock, access controls and berth plan are unverified. | world | [#1494] | Ticketed |

## `handoff-2/islands/watson-island/notes.md`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| H2-34 | The Japanese (Ichimura) garden and Jungle Island use OSM geometry; the garden is part of Watson detail. | world | [#1224], [#1494] | Ticketed |

## `handoff-2/nightlife/nightlife-brickell.csv`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-NL-e11even-miami | E11EVEN Miami at 29 NE 11th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1520] | Ticketed |
| DATA-NL-club-space | Club Space at 34 NE 11th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1521] | Ticketed |
| DATA-NL-floyd | Floyd at 34 NE 11th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1521] | Ticketed |
| DATA-NL-the-ground | The Ground at 34 NE 11th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1521] | Ticketed |
| DATA-NL-giselle-miami | Giselle Miami at 15 NE 11th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1522], [#1523] | Ticketed |
| DATA-NL-sugar | Sugar at 788 Brickell Plaza, 40th floor is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1284], [#1323], [#1334], [#1523], [#1524] | Ticketed |
| DATA-NL-tea-room-at-east-miami | Tea Room at EAST Miami at 788 Brickell Plaza, 40th floor is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1284], [#1323], [#1334], [#1523], [#1524] | Ticketed |
| DATA-NL-rosa-sky | Rosa Sky at 115 SW 8th Street, 22nd floor is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1523], [#1524] | Ticketed |
| DATA-NL-area-31 | Area 31 at 270 Biscayne Boulevard Way, 16th floor is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1525] | Ticketed |
| DATA-NL-kiki-on-the-river | Kiki on the River at 450 NW North River Drive is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1465], [#1525] | Ticketed |
| DATA-NL-jolene-sound-room | Jolene Sound Room at 200 E Flagler Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1522] | Ticketed |
| DATA-NL-mode | MODE at 2 S Miami Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1522] | Ticketed |
| DATA-NL-the-corner | The Corner at 1035 N Miami Avenue, Suite 101 is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1522] | Ticketed |
| DATA-NL-mama-tried | Mama Tried at 207 NE 1st Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1323], [#1334], [#1522] | Ticketed |
| DATA-NL-blackbird-ordinary | Blackbird Ordinary at 729 SW 1st Avenue is closed in 2026: kept in the nightlife table with status closed and not built or placed as open. | data | [#1334] | Built (#1334: `nightlife.json` `blackbird-ordinary`, status closed, placement not-built; `nightlife.test.ts`) |
| DATA-NL-better-days | Better Days at 75 SE 6th Street, Suite 103 (status unverified) gets a street front only, per its nightlife row. | data | [#1323], [#1334], [#1524] | Ticketed |

## `handoff-2/nightlife/nightlife-southbeach-additions.csv`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| DATA-NL-do-not-sit-on-the-furniture | Do Not Sit On The Furniture at 423 16th Street is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1334], [#1527] | Ticketed |
| DATA-NL-swizzle-rum-bar-drinkery | Swizzle Rum Bar & Drinkery at 1120 Collins Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1334], [#1527] | Ticketed |
| DATA-NL-serena-rooftop-at-moxy-south-beach | Serena Rooftop at Moxy South Beach at 915 Washington Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1334], [#1526] | Ticketed |
| DATA-NL-the-upside-at-moxy-south-beach | The Upside at Moxy South Beach at 915 Washington Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1334], [#1526] | Ticketed |
| DATA-NL-the-roof-at-esme | The Roof at Esmé at 1438 Washington Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1334], [#1526] | Ticketed |
| DATA-NL-rose-bar-at-delano | Rose Bar at Delano at 1685 Collins Avenue is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1263], [#1334], [#1528], [#1529] | Ticketed |
| DATA-NL-medium-cool-at-the-shelborne | Medium Cool at The Shelborne at 1801 Collins Avenue, 18th Street entrance is built as a lit venue front/space per its nightlife row (type, floor, indoor/outdoor, signage). | data | [#1334], [#1427], [#1529] | Ticketed |
| DATA-NL-medium-cool-at-the-gale-former-location | Medium Cool at the Gale, former location at 1690 Collins Avenue, Suite 2 is closed in 2026: kept in the nightlife table with status closed and not built or placed as open. | data | [#1334] | Built (#1334: `nightlife.json` `medium-cool-gale`, status closed, placement not-built, movedTo `medium-cool-shelborne`; `nightlife.test.ts`) |

## `ticket`

| ID | Requirement | Kind | Tickets | Status |
|---|---|---|---|---|
| AUD-1 | Every Miami building can be entered: kit low-rises through the M6c interior system, hero hotel ground floors, tower lobbies (owner rule "every building enterable") *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1358], [#1523], [#1528], [#1530] | Ticketed |
| AUD-2 | The owner reviews two finished kit fabric pilot tiles before the remaining tiles start *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1362], [#1363], [#1364] | Ticketed |
| AUD-3 | Server memory and tick are measured with the whole Miami zone awake in two rooms on 0.5 CPU / 512 MB, with a sub-zone fallback if it does not fit *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1507] | Ticketed |
| AUD-4 | Miami has ambience beds per district, night music bleed from venues and specific sources (Metromover, drawbridge bells, ship horns, cranes, banner plane) *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1516], [#1531], [#1540] | Ticketed |
| AUD-5 | Perf positions exist for Downtown streets, the islands and crossings, the aerial worst case and the phone tier *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1326], [#1479], [#1480], [#1481], [#1541] | Ticketed |
| AUD-6 | Fire cells, window holes, venue props and signs use per-district lazy tables like the chunk tables *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1325], [#1539] | Ticketed |
| AUD-7 | Destruction is switched on per district (Ocean Drive, Collins, Washington/clubs) and traffic, police and pedestrians route round Miami rubble *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1325], [#1535], [#1536], [#1537], [#1538] | Ticketed |
| AUD-8 | Civic landmarks missing from the packets are researched (G4) and then hand-built *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1346], [#1432], [#1433], [#1434], [#1435], [#1474], [#1475], [#1476], [#1477], [#1478], [#1592], [#1593], [#1594], [#1595] | Ticketed |
| AUD-9 | Every non-landmark footprint is dressed by the generic kit, one block-group ticket per tile, none skipped *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1296], [#1297], [#1362], [#1363], [#1365], [#1366], [#1367], [#1368], [#1369], [#1370], [#1371], [#1372], [#1373], [#1374], [#1375], [#1376], [#1377], [#1378], [#1379], [#1380], [#1381], [#1382], [#1383], [#1384], [#1386], [#1387], [#1388], [#1389], [#1390], [#1391], [#1392], [#1393], [#1394], [#1395], [#1396], [#1397], [#1398], [#1399], [#1400], [#1401], [#1402], [#1403], [#1404], [#1405], [#1406], [#1407], [#1408], [#1409], [#1410], [#1411], [#1412], [#1413], [#1414], [#1415], [#1416], [#1417], [#1418], [#1419], [#1420], [#1421] | Ticketed |
| AUD-10 | Towers under construction in 2026 beyond the three MI9 crane sites are built at their evidenced stage *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1452], [#1453] | Ticketed |
| AUD-11 | Every Miami data source has an attribution in CREDITS.md and the in-game credits *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1558] | Ticketed |
| AUD-12 | A two-client Playwright test covers waking, sharing and sleeping the Miami zone *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1559] | Ticketed |
| AUD-13 | Street furniture uses data where mapped and per-class defaults elsewhere (owner: needn't be perfect) *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1340], [#1440], [#1441], [#1442], [#1445], [#1451] | Ticketed (data part built: #1340 furnitureFor returns a mapped section or the class default) |
| AUD-14 | Roads, junctions, lanes and the walk graph exist for Miami before traffic and pedestrians *(audit 2026-12-11 (thread "Split the Miami tickets"))* | process | [#1441], [#1450], [#1500], [#1503] | Ticketed |
| AUD-CRYPTO-BEAR | A parody Crypto Bear stands at the real Miami Bull's spot (MDC Wolfson Campus, Building 1000, NE 1st Ave), in the bull's robotic faceted-metal, laser-eye design language, from a restyled CC bear model, stored in Miami-local coordinates *(owner 2026-12-11)* | visual | [#1637] | Ticketed |

<!-- issue links -->

## North extension (MI15, `docs/miami/NORTH.md`)

Added 2026-12-11 when the owner answered question 2: the Convention Center, the Holocaust Memorial and the Botanical Garden wait for a separate phase after the south part. NORTH-20 to NORTH-26 (part B, the mainland to Wynwood) were added the same day.

| Id | Requirement | Area | Tickets | Status |
|---|---|---|---|---|
| NORTH-1 | The north extension is a separate phase after the south part: it starts only on the owner's go. Stage A1 covers the land from the data edge (packet-local z −2200) north to the Collins Canal and, east of Lake Pancoast, to about 24th Street, ending at a plain data edge; Mid-Beach follows as stage A2 (NORTH-27) *(NORTH.md, moved north 2026-12-11)* | process | [#1584], [#1588] | Ticketed |
| NORTH-2 | One rectangle `MIAMI_CORE_NORTH` (both shores, to about local z −5380) joins `MIAMI_SEA` in `MIAMI_EXTENT` and `SEA_BOUNDS`; every "is this Miami" check reads the extent; `seaWalls()` and the airspace follow the union with no special case *(NORTH.md, moved north 2026-12-11)* | world | [#1585] | Ticketed |
| NORTH-3 | Nothing on the original map wakes the zone or loads Miami after the extension (every original land stays more than `MIAMI_RANGE` + slack from Miami's coast); idle and awake heap and tick stay within the gates *(NORTH.md, moved north 2026-12-11)* | server | [#1585] | Ticketed |
| NORTH-4 | Footprints, streets, land use, water and places north of the data edge come from Overture with provenance and LiDAR roof heights; no footprint is clipped at the old data edge or at the new edge *(NORTH.md, owner 2026-12-11)* | data | [#1586] | Ticketed |
| NORTH-5 | The extension follows the #1569 grid: one cell, tile and district per building; a new `collins-park` district of whole tiles; the tile row across the old data edge stays in `south-beach` *(NORTH.md, owner 2026-12-11)* | data | [#1586], [#1590] | Ticketed |
| NORTH-6 | Lane counts for the extension's streets come from OSM tags (Geofabrik allowed 2026-12-11), class defaults only where untagged and flagged *(NORTH.md, owner 2026-12-11)* | data | [#1586], [#1603] | Ticketed |
| NORTH-7 | The Codex "handoff-north" research (facades, photos, the memorial's layout, the garden, the canal's crests and bridges, the beach profile, lifeguard colours) is delivered and ingested *(NORTH.md, owner 2026-12-11)* | data | [#1587] | Ticketed |
| NORTH-8 | The Collins Canal has its real south bank and seawall along Dade Boulevard; until stage A2 builds the north bank the bridges' south approaches end in turnarounds *(NORTH.md, moved north 2026-12-11)* | world | [#1588], [#1589] | Ticketed |
| NORTH-9 | Beach, dunes, wrack line, seabed and Beachwalk continue north to stage A1's data edge with no seam at the old edge (local z −2200); no inlet is invented *(NORTH.md, moved north 2026-12-11)* | world | [#1588], [#1602] | Ticketed |
| NORTH-10 | Every street in the extension is driveable with sidewalks and joins the south's streets at the old data edge (local z −2200) *(NORTH.md, owner 2026-12-11)* | world | [#1589] | Ticketed |
| NORTH-11 | Every building in the extension stands as massing at its real height, with map tile, POIs and `?at=` places *(NORTH.md, owner 2026-12-11)* | world | [#1590] | Ticketed |
| NORTH-12 | The owner reviews the north blockout for scale and placement before anything is dressed *(NORTH.md, owner 2026-12-11)* | process | [#1591], [#1614] | Ticketed |
| NORTH-13 | The extension's landmarks are hand-built: Convention Center, Holocaust Memorial, Botanical Garden, Bass Museum and Collins Park, Regional Library and Miami City Ballet, the Setai, the Shore Club, W South Beach, the 1 Hotel (brands under parody names) *(NORTH.md, owner 2026-12-11)* | buildings | [#1432], [#1592], [#1593], [#1594], [#1595], [#1596], [#1597], [#1598], [#1599] | Ticketed |
| NORTH-14 | The Holocaust Memorial is treated with respect: not destructible, nothing placed on or in it, no decals, no parody or joke text near it, lit softly *(NORTH.md, owner 2026-12-11)* | buildings | [#1592] | Ticketed |
| NORTH-15 | Every other footprint in the extension gets a kit facade (two fabric tiles) *(NORTH.md, owner 2026-12-11)* | buildings | [#1600], [#1601] | Ticketed |
| NORTH-16 | Street furniture, lifeguard stations, palms and lamps north of the data edge reuse existing models varied by scale, tint and rotation *(NORTH.md, owner 2026-12-11)* | world | [#1602], [#1632] | Ticketed |
| NORTH-17 | Traffic, pedestrians, police, parked cars, map routing, respawn, the banner plane and ambience work in the extension *(NORTH.md, owner 2026-12-11)* | gameplay | [#1603], [#1633] | Ticketed |
| NORTH-18 | The extension holds every budget at its new perf positions and passes a realism review and the owner's sign-off *(NORTH.md, owner 2026-12-11)* | perf | [#1604], [#1634] | Ticketed |
| NORTH-19 | The Codex brief for the north extension is written before the phase starts so the research can run early *(NORTH.md, owner 2026-12-11)* | process | [#1587] | Ticketed |
| NORTH-20 | The mainland north's landmarks are hand-built: the Wynwood Walls, the Margulies Collection, the Museum of Graffiti, Mana Wynwood and the Bakehouse, the Shops at Midtown (parody), the Edgewater towers *(NORTH.md part B, owner 2026-12-11)* | buildings | [#1615], [#1616], [#1617], [#1618], [#1619], [#1620] | Ticketed |
| NORTH-21 | The mainland north collides with nothing since the move: the Westshore far region and the four backdrop keys are untouched, the bay's south wall stays closed, and the north bay is plain sea inside `MIAMI_CORE_NORTH` with no step in the bed *(NORTH.md, moved north 2026-12-11)* | world | [#1607], [#1611] | Ticketed |
| NORTH-22 | Miami streams per tile: a player at one end of Miami keeps no colliders, tiles or chunks of the other end alive on the server or the client; the original map's spawn budgets and the Medium first download are unchanged *(NORTH.md, moved north 2026-12-11)* | perf | [#1608] | Ticketed |
| NORTH-23 | The Codex part B research (landmarks, Edgewater towers, Wynwood street character, Edgewater bay edge, edge interchanges) is delivered and ingested; mural photos never ship *(NORTH.md part B, owner 2026-12-11)* | data | [#1610] | Ticketed |
| NORTH-24 | The mainland north from the data edge to NE/NW 36th Street has clean data, land, driveable streets and massing at real heights, in districts `edgewater` and `wynwood` *(NORTH.md part B, owner 2026-12-11)* | world | [#1609], [#1611], [#1612], [#1613] | Ticketed |
| NORTH-25 | No real mural or artwork is copied; Wynwood's walls use an original or CC0 street-art set *(NORTH.md part B, owner 2026-12-11)* | rights | [#1621], [#1615], [#1617] | Ticketed |
| NORTH-26 | Every other footprint in the mainland north gets a kit facade or, west of I-95, the far shell *(NORTH.md part B, owner 2026-12-11)* | buildings | [#1622], [#1623], [#1624], [#1625], [#1626], [#1627], [#1628], [#1629], [#1630], [#1631] | Ticketed |
| NORTH-27 | Miami Beach continues through Mid-Beach to about 47th Street (the canal's north bank, Bayshore, the Sunset Islands, the Faena district, 41st Street, the Fontainebleau and the Eden Roc) at 1:1, and the Julia Tuttle Causeway is a driveable crossing to the Design District *(NORTH.md, moved north 2026-12-11)* | world | [#1647] | Ticketed |
| NORTH-28 | The Design District (NE 38th to about 42nd Street) is built at 1:1 with its pedestrian core, garages and museums; public art is original stand-ins, never copies (owner: "I want the Art District as well") *(NORTH.md, moved north 2026-12-11)* | world | [#1648] | Ticketed |
| NORTH-29 | Real Miami stands north of the original map (`MIAMI_ORIGIN` (4500, −8188)); a frame move is always a whole number of 256 m tiles; no Miami world literal lives in code or tests; committed source data is packet-local and placed through the frame *(NORTH.md, moved north 2026-12-11)* | world | [#1644] | Ticketed |
| NORTH-30 | Miami reaches Fort Lauderdale by cut segments: kept stretches exactly 1:1, each with its own tile-aligned origin, joined by 512 m invented seams; the owner picks the stretches *(NORTH.md, moved north 2026-12-11)* | world | [#1646], [#1679] | Ticketed |
| NORTH-31 | Nothing is built north of world z −16384 until 32-bit precision there is measured and accepted (parked and driven cars, slow walking, debris, camera shimmer) *(NORTH.md, moved north 2026-12-11)* | perf | [#1645], [#1679] | Built (#1645 measured: fine to −16384, [precision.md](precision.md); awaiting the owner) |
| NORTH-32 | Standing in one segment loads and wakes nothing of another *(NORTH.md, moved north 2026-12-11)* | perf | [#1646] | Ticketed |


## Island data pass, amendments 2026-12-11

Ticket bodies #1216 to #1549 (islands, port, causeways, data) were re-read against the imported Codex water and civic data (PRs #1639, #1642, #1650, #1652), the move north and the foundation fixes. Row text above stays as the source wording; where a row changes, this list wins. Each ticket's own "Addendum 2026-12-11 (island data, move north, foundation fixes)" has the numbers.

| Row or ticket | Change |
|---|---|
| ISL-45, DATA-ISL-key-biscayne, DATA-ISL-virginia-* (#1305, #1310, #1492, #1493) | The south extension (decision A) is impossible after the move north. Key Biscayne becomes horizon only (#1310, now unconditional) or a later cut segment (#1646). #1492 criteria 13 to 15 and #1493 criteria 6 to 8 are withdrawn. #1310 gains: the horizon group must not intersect the Northgate backdrop or the original map's far regions. |
| ISL-50, DATA-ISL-virginia-key (#1492, #1305) | Virginia Key land is fed from the packet ring in `island-boundaries.geojson`, not `shoreline.json` (ring 28613 is split in four pieces). |
| DATA-BR-874544 (#1310), DATA-BR-874543 (#1492) | 874544 samples change from 26 county rows to 2x30 on the OSM ways. 874543 pier deck samples need ingest via #1339 (only in `island-bridge-decks.csv`). |
| DATA-ISL-fisher-main-marina, SPEC-8b-3, ISL-34 (#1491, #1303) | Reach and water-test point move to marinas.json (-1225, 1500) (the indexed point reads +1.03 m, a structure cell). |
| DATA-ISL-fisher-ferry, DATA-ISL-terminal-ferry (#1491) | Add the two OSM ferry terminals to the mismatch list; the second Fisher landing (north-east) is optional. |
| ISL-26, PKT-REQ-10 (#1489) | Ring 28611 is the Vanderbilt outer arm and belongs to #1491, not a neighbour. New tiny deliverable on #1489: Fisher heliport (SPEC-3-13). |
| SPEC-8b-4 (#1490) | Criterion 4 was false against the data: an unnamed 43.16 m block is taller than Palazzo Del Sol (41.68 m). |
| #1337 (footprints) | Venetians need at least 286 more footprints (584 vs county 966): +22 Biscayne, +57 San Marco, +44 San Marino, +77 Di Lido, +86 Rivo Alto, +2 Belle Isle; Star +7; Palm and Hibiscus none. |
| #1482, #1484 | Add tower-kit decisions: Biscayne 3 towers, Belle Isle 9th tower (`ot-w192461631`). |
| #1483 | Di Lido's north tip lies outside `MIAMI_SEA` since the move (17,157 m², 7.9%): needs #1585 or a recorded clip. |
| #1485, #1339 | Draw-bridge clearances come from bridges.json (West 3.658 m, East 1.853 m, fixed spans 1.346 m, USCG), replacing the old FHWA 4.88 m. |
| #1486 | Obelisk height is published-only (29.57 m, no LiDAR roof). Gatehouse candidates `ot-w602097115`, `ot-w602097116`. |
| #1487 | Palm Island park test relaxed. |
| #1224, #1494 | Watson has 45 footprints, not 88 (AC11 targets 45 plus #1337). AC2 ground moves to #1571/#1338. Place link `?at=watson-island`. |
| #1467 | AC9 takes crests from seawalls.json, adds the riprap edge, and adds a tower-in-podium shaft outline for `bk-w300757099`. |
| #1230 | AC3 and AC6 take the published NBI 876414 values (fixed, 2.438 m above MHW). |
| #1344, #1341, #1343 | #1344 AC1, AC3 and AC8 amended (the 1 m holdout tolerance is unattainable: median 0.253 m, 100 holdouts over 1 m). #1341 AC3 coverage restated (7 non-wall reaches). #1343 Part A delivered in repo form; Part B (ingest and swap) open. |
| #1515 | Brand test runs over 121 landmark rows. |
| #1513 | Drops the #1335/#1336 land input: island lands already exist in `coast-data.ts`. |
| #1315, #1310 | Out-of-zone marinas (Hurricane Cove, River Cove, River Landing, Maule Lake) are not built. |
| #1495 | Crest tests per berth (19 lines, berths 8 to 10 have none); add a portal cap-height test (25.6 to 26.3 m NAVD88); lanes 3 per direction on the Port Boulevard bridges; non-overlap uses the new polygons; area target 2,060,270 m². Now blocked by #1571. |
| #1496 | AA and C tests use the new polygons; Garage AA is 31 m; berth 10 is out; Garage A is 0.83 m lower than Terminal A. |
| #1497 | Terminal G dates and stage (steel in place July 2026, operational 2027-12-01 target); F identified by its polygon; V is estimated, not published; check E against Terminal 10. |
| #1498 | Yard envelope is the 74 ha polygon; straddle carriers become rubber-tyred gantries; no crane model exists in `assets/models`. |
| #1227, #1233 | #1227: 4 lanes each way on the west structure only (3 on the east); published soffits (19.872 m, 10.745 m) replace the estimate. #1233: add the 18 NBI deck medians as controls; the flat 4.5 m street clearance fails real NBI values (4.1 to 4.7 m). Both now blocked by #1570. |
| #1347 | All but the open gaps is delivered; stays open as the home for them (Terminal G floors, berths 8 to 9, I-395 as-built, channel footprints, container blocks, portal header, ship air drafts). |

[#1184]: https://github.com/BigOleHealz/Video-Game/issues/1184
[#1192]: https://github.com/BigOleHealz/Video-Game/issues/1192
[#1193]: https://github.com/BigOleHealz/Video-Game/issues/1193
[#1194]: https://github.com/BigOleHealz/Video-Game/issues/1194
[#1207]: https://github.com/BigOleHealz/Video-Game/issues/1207
[#1215]: https://github.com/BigOleHealz/Video-Game/issues/1215
[#1216]: https://github.com/BigOleHealz/Video-Game/issues/1216
[#1217]: https://github.com/BigOleHealz/Video-Game/issues/1217
[#1218]: https://github.com/BigOleHealz/Video-Game/issues/1218
[#1219]: https://github.com/BigOleHealz/Video-Game/issues/1219
[#1220]: https://github.com/BigOleHealz/Video-Game/issues/1220
[#1221]: https://github.com/BigOleHealz/Video-Game/issues/1221
[#1222]: https://github.com/BigOleHealz/Video-Game/issues/1222
[#1223]: https://github.com/BigOleHealz/Video-Game/issues/1223
[#1224]: https://github.com/BigOleHealz/Video-Game/issues/1224
[#1225]: https://github.com/BigOleHealz/Video-Game/issues/1225
[#1226]: https://github.com/BigOleHealz/Video-Game/issues/1226
[#1227]: https://github.com/BigOleHealz/Video-Game/issues/1227
[#1228]: https://github.com/BigOleHealz/Video-Game/issues/1228
[#1229]: https://github.com/BigOleHealz/Video-Game/issues/1229
[#1230]: https://github.com/BigOleHealz/Video-Game/issues/1230
[#1231]: https://github.com/BigOleHealz/Video-Game/issues/1231
[#1232]: https://github.com/BigOleHealz/Video-Game/issues/1232
[#1233]: https://github.com/BigOleHealz/Video-Game/issues/1233
[#1234]: https://github.com/BigOleHealz/Video-Game/issues/1234
[#1235]: https://github.com/BigOleHealz/Video-Game/issues/1235
[#1236]: https://github.com/BigOleHealz/Video-Game/issues/1236
[#1237]: https://github.com/BigOleHealz/Video-Game/issues/1237
[#1238]: https://github.com/BigOleHealz/Video-Game/issues/1238
[#1239]: https://github.com/BigOleHealz/Video-Game/issues/1239
[#1240]: https://github.com/BigOleHealz/Video-Game/issues/1240
[#1241]: https://github.com/BigOleHealz/Video-Game/issues/1241
[#1242]: https://github.com/BigOleHealz/Video-Game/issues/1242
[#1243]: https://github.com/BigOleHealz/Video-Game/issues/1243
[#1244]: https://github.com/BigOleHealz/Video-Game/issues/1244
[#1245]: https://github.com/BigOleHealz/Video-Game/issues/1245
[#1246]: https://github.com/BigOleHealz/Video-Game/issues/1246
[#1247]: https://github.com/BigOleHealz/Video-Game/issues/1247
[#1248]: https://github.com/BigOleHealz/Video-Game/issues/1248
[#1249]: https://github.com/BigOleHealz/Video-Game/issues/1249
[#1250]: https://github.com/BigOleHealz/Video-Game/issues/1250
[#1251]: https://github.com/BigOleHealz/Video-Game/issues/1251
[#1252]: https://github.com/BigOleHealz/Video-Game/issues/1252
[#1253]: https://github.com/BigOleHealz/Video-Game/issues/1253
[#1254]: https://github.com/BigOleHealz/Video-Game/issues/1254
[#1255]: https://github.com/BigOleHealz/Video-Game/issues/1255
[#1256]: https://github.com/BigOleHealz/Video-Game/issues/1256
[#1257]: https://github.com/BigOleHealz/Video-Game/issues/1257
[#1258]: https://github.com/BigOleHealz/Video-Game/issues/1258
[#1259]: https://github.com/BigOleHealz/Video-Game/issues/1259
[#1260]: https://github.com/BigOleHealz/Video-Game/issues/1260
[#1261]: https://github.com/BigOleHealz/Video-Game/issues/1261
[#1262]: https://github.com/BigOleHealz/Video-Game/issues/1262
[#1263]: https://github.com/BigOleHealz/Video-Game/issues/1263
[#1264]: https://github.com/BigOleHealz/Video-Game/issues/1264
[#1265]: https://github.com/BigOleHealz/Video-Game/issues/1265
[#1266]: https://github.com/BigOleHealz/Video-Game/issues/1266
[#1267]: https://github.com/BigOleHealz/Video-Game/issues/1267
[#1268]: https://github.com/BigOleHealz/Video-Game/issues/1268
[#1269]: https://github.com/BigOleHealz/Video-Game/issues/1269
[#1270]: https://github.com/BigOleHealz/Video-Game/issues/1270
[#1271]: https://github.com/BigOleHealz/Video-Game/issues/1271
[#1272]: https://github.com/BigOleHealz/Video-Game/issues/1272
[#1273]: https://github.com/BigOleHealz/Video-Game/issues/1273
[#1274]: https://github.com/BigOleHealz/Video-Game/issues/1274
[#1275]: https://github.com/BigOleHealz/Video-Game/issues/1275
[#1276]: https://github.com/BigOleHealz/Video-Game/issues/1276
[#1277]: https://github.com/BigOleHealz/Video-Game/issues/1277
[#1278]: https://github.com/BigOleHealz/Video-Game/issues/1278
[#1279]: https://github.com/BigOleHealz/Video-Game/issues/1279
[#1280]: https://github.com/BigOleHealz/Video-Game/issues/1280
[#1281]: https://github.com/BigOleHealz/Video-Game/issues/1281
[#1282]: https://github.com/BigOleHealz/Video-Game/issues/1282
[#1283]: https://github.com/BigOleHealz/Video-Game/issues/1283
[#1284]: https://github.com/BigOleHealz/Video-Game/issues/1284
[#1285]: https://github.com/BigOleHealz/Video-Game/issues/1285
[#1286]: https://github.com/BigOleHealz/Video-Game/issues/1286
[#1287]: https://github.com/BigOleHealz/Video-Game/issues/1287
[#1288]: https://github.com/BigOleHealz/Video-Game/issues/1288
[#1289]: https://github.com/BigOleHealz/Video-Game/issues/1289
[#1290]: https://github.com/BigOleHealz/Video-Game/issues/1290
[#1291]: https://github.com/BigOleHealz/Video-Game/issues/1291
[#1292]: https://github.com/BigOleHealz/Video-Game/issues/1292
[#1293]: https://github.com/BigOleHealz/Video-Game/issues/1293
[#1294]: https://github.com/BigOleHealz/Video-Game/issues/1294
[#1295]: https://github.com/BigOleHealz/Video-Game/issues/1295
[#1296]: https://github.com/BigOleHealz/Video-Game/issues/1296
[#1297]: https://github.com/BigOleHealz/Video-Game/issues/1297
[#1298]: https://github.com/BigOleHealz/Video-Game/issues/1298
[#1299]: https://github.com/BigOleHealz/Video-Game/issues/1299
[#1300]: https://github.com/BigOleHealz/Video-Game/issues/1300
[#1301]: https://github.com/BigOleHealz/Video-Game/issues/1301
[#1302]: https://github.com/BigOleHealz/Video-Game/issues/1302
[#1303]: https://github.com/BigOleHealz/Video-Game/issues/1303
[#1304]: https://github.com/BigOleHealz/Video-Game/issues/1304
[#1305]: https://github.com/BigOleHealz/Video-Game/issues/1305
[#1306]: https://github.com/BigOleHealz/Video-Game/issues/1306
[#1307]: https://github.com/BigOleHealz/Video-Game/issues/1307
[#1308]: https://github.com/BigOleHealz/Video-Game/issues/1308
[#1309]: https://github.com/BigOleHealz/Video-Game/issues/1309
[#1310]: https://github.com/BigOleHealz/Video-Game/issues/1310
[#1311]: https://github.com/BigOleHealz/Video-Game/issues/1311
[#1312]: https://github.com/BigOleHealz/Video-Game/issues/1312
[#1313]: https://github.com/BigOleHealz/Video-Game/issues/1313
[#1314]: https://github.com/BigOleHealz/Video-Game/issues/1314
[#1315]: https://github.com/BigOleHealz/Video-Game/issues/1315
[#1316]: https://github.com/BigOleHealz/Video-Game/issues/1316
[#1317]: https://github.com/BigOleHealz/Video-Game/issues/1317
[#1318]: https://github.com/BigOleHealz/Video-Game/issues/1318
[#1319]: https://github.com/BigOleHealz/Video-Game/issues/1319
[#1320]: https://github.com/BigOleHealz/Video-Game/issues/1320
[#1321]: https://github.com/BigOleHealz/Video-Game/issues/1321
[#1322]: https://github.com/BigOleHealz/Video-Game/issues/1322
[#1323]: https://github.com/BigOleHealz/Video-Game/issues/1323
[#1324]: https://github.com/BigOleHealz/Video-Game/issues/1324
[#1325]: https://github.com/BigOleHealz/Video-Game/issues/1325
[#1326]: https://github.com/BigOleHealz/Video-Game/issues/1326
[#1327]: https://github.com/BigOleHealz/Video-Game/issues/1327
[#1332]: https://github.com/BigOleHealz/Video-Game/issues/1332
[#1333]: https://github.com/BigOleHealz/Video-Game/issues/1333
[#1334]: https://github.com/BigOleHealz/Video-Game/issues/1334
[#1335]: https://github.com/BigOleHealz/Video-Game/issues/1335
[#1336]: https://github.com/BigOleHealz/Video-Game/issues/1336
[#1337]: https://github.com/BigOleHealz/Video-Game/issues/1337
[#1338]: https://github.com/BigOleHealz/Video-Game/issues/1338
[#1339]: https://github.com/BigOleHealz/Video-Game/issues/1339
[#1340]: https://github.com/BigOleHealz/Video-Game/issues/1340
[#1341]: https://github.com/BigOleHealz/Video-Game/issues/1341
[#1342]: https://github.com/BigOleHealz/Video-Game/issues/1342
[#1343]: https://github.com/BigOleHealz/Video-Game/issues/1343
[#1344]: https://github.com/BigOleHealz/Video-Game/issues/1344
[#1345]: https://github.com/BigOleHealz/Video-Game/issues/1345
[#1346]: https://github.com/BigOleHealz/Video-Game/issues/1346
[#1347]: https://github.com/BigOleHealz/Video-Game/issues/1347
[#1348]: https://github.com/BigOleHealz/Video-Game/issues/1348
[#1349]: https://github.com/BigOleHealz/Video-Game/issues/1349
[#1350]: https://github.com/BigOleHealz/Video-Game/issues/1350
[#1351]: https://github.com/BigOleHealz/Video-Game/issues/1351
[#1352]: https://github.com/BigOleHealz/Video-Game/issues/1352
[#1353]: https://github.com/BigOleHealz/Video-Game/issues/1353
[#1354]: https://github.com/BigOleHealz/Video-Game/issues/1354
[#1355]: https://github.com/BigOleHealz/Video-Game/issues/1355
[#1356]: https://github.com/BigOleHealz/Video-Game/issues/1356
[#1357]: https://github.com/BigOleHealz/Video-Game/issues/1357
[#1358]: https://github.com/BigOleHealz/Video-Game/issues/1358
[#1359]: https://github.com/BigOleHealz/Video-Game/issues/1359
[#1360]: https://github.com/BigOleHealz/Video-Game/issues/1360
[#1361]: https://github.com/BigOleHealz/Video-Game/issues/1361
[#1362]: https://github.com/BigOleHealz/Video-Game/issues/1362
[#1363]: https://github.com/BigOleHealz/Video-Game/issues/1363
[#1364]: https://github.com/BigOleHealz/Video-Game/issues/1364
[#1365]: https://github.com/BigOleHealz/Video-Game/issues/1365
[#1366]: https://github.com/BigOleHealz/Video-Game/issues/1366
[#1367]: https://github.com/BigOleHealz/Video-Game/issues/1367
[#1368]: https://github.com/BigOleHealz/Video-Game/issues/1368
[#1369]: https://github.com/BigOleHealz/Video-Game/issues/1369
[#1370]: https://github.com/BigOleHealz/Video-Game/issues/1370
[#1371]: https://github.com/BigOleHealz/Video-Game/issues/1371
[#1372]: https://github.com/BigOleHealz/Video-Game/issues/1372
[#1373]: https://github.com/BigOleHealz/Video-Game/issues/1373
[#1374]: https://github.com/BigOleHealz/Video-Game/issues/1374
[#1375]: https://github.com/BigOleHealz/Video-Game/issues/1375
[#1376]: https://github.com/BigOleHealz/Video-Game/issues/1376
[#1377]: https://github.com/BigOleHealz/Video-Game/issues/1377
[#1378]: https://github.com/BigOleHealz/Video-Game/issues/1378
[#1379]: https://github.com/BigOleHealz/Video-Game/issues/1379
[#1380]: https://github.com/BigOleHealz/Video-Game/issues/1380
[#1381]: https://github.com/BigOleHealz/Video-Game/issues/1381
[#1382]: https://github.com/BigOleHealz/Video-Game/issues/1382
[#1383]: https://github.com/BigOleHealz/Video-Game/issues/1383
[#1384]: https://github.com/BigOleHealz/Video-Game/issues/1384
[#1385]: https://github.com/BigOleHealz/Video-Game/issues/1385
[#1386]: https://github.com/BigOleHealz/Video-Game/issues/1386
[#1387]: https://github.com/BigOleHealz/Video-Game/issues/1387
[#1388]: https://github.com/BigOleHealz/Video-Game/issues/1388
[#1389]: https://github.com/BigOleHealz/Video-Game/issues/1389
[#1390]: https://github.com/BigOleHealz/Video-Game/issues/1390
[#1391]: https://github.com/BigOleHealz/Video-Game/issues/1391
[#1392]: https://github.com/BigOleHealz/Video-Game/issues/1392
[#1393]: https://github.com/BigOleHealz/Video-Game/issues/1393
[#1394]: https://github.com/BigOleHealz/Video-Game/issues/1394
[#1395]: https://github.com/BigOleHealz/Video-Game/issues/1395
[#1396]: https://github.com/BigOleHealz/Video-Game/issues/1396
[#1397]: https://github.com/BigOleHealz/Video-Game/issues/1397
[#1398]: https://github.com/BigOleHealz/Video-Game/issues/1398
[#1399]: https://github.com/BigOleHealz/Video-Game/issues/1399
[#1400]: https://github.com/BigOleHealz/Video-Game/issues/1400
[#1401]: https://github.com/BigOleHealz/Video-Game/issues/1401
[#1402]: https://github.com/BigOleHealz/Video-Game/issues/1402
[#1403]: https://github.com/BigOleHealz/Video-Game/issues/1403
[#1404]: https://github.com/BigOleHealz/Video-Game/issues/1404
[#1405]: https://github.com/BigOleHealz/Video-Game/issues/1405
[#1406]: https://github.com/BigOleHealz/Video-Game/issues/1406
[#1407]: https://github.com/BigOleHealz/Video-Game/issues/1407
[#1408]: https://github.com/BigOleHealz/Video-Game/issues/1408
[#1409]: https://github.com/BigOleHealz/Video-Game/issues/1409
[#1410]: https://github.com/BigOleHealz/Video-Game/issues/1410
[#1411]: https://github.com/BigOleHealz/Video-Game/issues/1411
[#1412]: https://github.com/BigOleHealz/Video-Game/issues/1412
[#1413]: https://github.com/BigOleHealz/Video-Game/issues/1413
[#1414]: https://github.com/BigOleHealz/Video-Game/issues/1414
[#1415]: https://github.com/BigOleHealz/Video-Game/issues/1415
[#1416]: https://github.com/BigOleHealz/Video-Game/issues/1416
[#1417]: https://github.com/BigOleHealz/Video-Game/issues/1417
[#1418]: https://github.com/BigOleHealz/Video-Game/issues/1418
[#1419]: https://github.com/BigOleHealz/Video-Game/issues/1419
[#1420]: https://github.com/BigOleHealz/Video-Game/issues/1420
[#1421]: https://github.com/BigOleHealz/Video-Game/issues/1421
[#1422]: https://github.com/BigOleHealz/Video-Game/issues/1422
[#1423]: https://github.com/BigOleHealz/Video-Game/issues/1423
[#1424]: https://github.com/BigOleHealz/Video-Game/issues/1424
[#1425]: https://github.com/BigOleHealz/Video-Game/issues/1425
[#1426]: https://github.com/BigOleHealz/Video-Game/issues/1426
[#1427]: https://github.com/BigOleHealz/Video-Game/issues/1427
[#1428]: https://github.com/BigOleHealz/Video-Game/issues/1428
[#1429]: https://github.com/BigOleHealz/Video-Game/issues/1429
[#1430]: https://github.com/BigOleHealz/Video-Game/issues/1430
[#1431]: https://github.com/BigOleHealz/Video-Game/issues/1431
[#1432]: https://github.com/BigOleHealz/Video-Game/issues/1432
[#1433]: https://github.com/BigOleHealz/Video-Game/issues/1433
[#1434]: https://github.com/BigOleHealz/Video-Game/issues/1434
[#1435]: https://github.com/BigOleHealz/Video-Game/issues/1435
[#1436]: https://github.com/BigOleHealz/Video-Game/issues/1436
[#1437]: https://github.com/BigOleHealz/Video-Game/issues/1437
[#1438]: https://github.com/BigOleHealz/Video-Game/issues/1438
[#1439]: https://github.com/BigOleHealz/Video-Game/issues/1439
[#1440]: https://github.com/BigOleHealz/Video-Game/issues/1440
[#1441]: https://github.com/BigOleHealz/Video-Game/issues/1441
[#1442]: https://github.com/BigOleHealz/Video-Game/issues/1442
[#1443]: https://github.com/BigOleHealz/Video-Game/issues/1443
[#1444]: https://github.com/BigOleHealz/Video-Game/issues/1444
[#1445]: https://github.com/BigOleHealz/Video-Game/issues/1445
[#1446]: https://github.com/BigOleHealz/Video-Game/issues/1446
[#1447]: https://github.com/BigOleHealz/Video-Game/issues/1447
[#1449]: https://github.com/BigOleHealz/Video-Game/issues/1449
[#1450]: https://github.com/BigOleHealz/Video-Game/issues/1450
[#1451]: https://github.com/BigOleHealz/Video-Game/issues/1451
[#1452]: https://github.com/BigOleHealz/Video-Game/issues/1452
[#1453]: https://github.com/BigOleHealz/Video-Game/issues/1453
[#1454]: https://github.com/BigOleHealz/Video-Game/issues/1454
[#1455]: https://github.com/BigOleHealz/Video-Game/issues/1455
[#1456]: https://github.com/BigOleHealz/Video-Game/issues/1456
[#1457]: https://github.com/BigOleHealz/Video-Game/issues/1457
[#1458]: https://github.com/BigOleHealz/Video-Game/issues/1458
[#1459]: https://github.com/BigOleHealz/Video-Game/issues/1459
[#1460]: https://github.com/BigOleHealz/Video-Game/issues/1460
[#1461]: https://github.com/BigOleHealz/Video-Game/issues/1461
[#1462]: https://github.com/BigOleHealz/Video-Game/issues/1462
[#1463]: https://github.com/BigOleHealz/Video-Game/issues/1463
[#1464]: https://github.com/BigOleHealz/Video-Game/issues/1464
[#1465]: https://github.com/BigOleHealz/Video-Game/issues/1465
[#1466]: https://github.com/BigOleHealz/Video-Game/issues/1466
[#1467]: https://github.com/BigOleHealz/Video-Game/issues/1467
[#1468]: https://github.com/BigOleHealz/Video-Game/issues/1468
[#1469]: https://github.com/BigOleHealz/Video-Game/issues/1469
[#1470]: https://github.com/BigOleHealz/Video-Game/issues/1470
[#1471]: https://github.com/BigOleHealz/Video-Game/issues/1471
[#1472]: https://github.com/BigOleHealz/Video-Game/issues/1472
[#1473]: https://github.com/BigOleHealz/Video-Game/issues/1473
[#1474]: https://github.com/BigOleHealz/Video-Game/issues/1474
[#1475]: https://github.com/BigOleHealz/Video-Game/issues/1475
[#1476]: https://github.com/BigOleHealz/Video-Game/issues/1476
[#1477]: https://github.com/BigOleHealz/Video-Game/issues/1477
[#1478]: https://github.com/BigOleHealz/Video-Game/issues/1478
[#1479]: https://github.com/BigOleHealz/Video-Game/issues/1479
[#1480]: https://github.com/BigOleHealz/Video-Game/issues/1480
[#1481]: https://github.com/BigOleHealz/Video-Game/issues/1481
[#1482]: https://github.com/BigOleHealz/Video-Game/issues/1482
[#1483]: https://github.com/BigOleHealz/Video-Game/issues/1483
[#1484]: https://github.com/BigOleHealz/Video-Game/issues/1484
[#1485]: https://github.com/BigOleHealz/Video-Game/issues/1485
[#1486]: https://github.com/BigOleHealz/Video-Game/issues/1486
[#1487]: https://github.com/BigOleHealz/Video-Game/issues/1487
[#1488]: https://github.com/BigOleHealz/Video-Game/issues/1488
[#1489]: https://github.com/BigOleHealz/Video-Game/issues/1489
[#1490]: https://github.com/BigOleHealz/Video-Game/issues/1490
[#1491]: https://github.com/BigOleHealz/Video-Game/issues/1491
[#1492]: https://github.com/BigOleHealz/Video-Game/issues/1492
[#1493]: https://github.com/BigOleHealz/Video-Game/issues/1493
[#1494]: https://github.com/BigOleHealz/Video-Game/issues/1494
[#1495]: https://github.com/BigOleHealz/Video-Game/issues/1495
[#1496]: https://github.com/BigOleHealz/Video-Game/issues/1496
[#1497]: https://github.com/BigOleHealz/Video-Game/issues/1497
[#1498]: https://github.com/BigOleHealz/Video-Game/issues/1498
[#1499]: https://github.com/BigOleHealz/Video-Game/issues/1499
[#1500]: https://github.com/BigOleHealz/Video-Game/issues/1500
[#1501]: https://github.com/BigOleHealz/Video-Game/issues/1501
[#1502]: https://github.com/BigOleHealz/Video-Game/issues/1502
[#1503]: https://github.com/BigOleHealz/Video-Game/issues/1503
[#1504]: https://github.com/BigOleHealz/Video-Game/issues/1504
[#1505]: https://github.com/BigOleHealz/Video-Game/issues/1505
[#1506]: https://github.com/BigOleHealz/Video-Game/issues/1506
[#1507]: https://github.com/BigOleHealz/Video-Game/issues/1507
[#1508]: https://github.com/BigOleHealz/Video-Game/issues/1508
[#1509]: https://github.com/BigOleHealz/Video-Game/issues/1509
[#1510]: https://github.com/BigOleHealz/Video-Game/issues/1510
[#1511]: https://github.com/BigOleHealz/Video-Game/issues/1511
[#1512]: https://github.com/BigOleHealz/Video-Game/issues/1512
[#1513]: https://github.com/BigOleHealz/Video-Game/issues/1513
[#1514]: https://github.com/BigOleHealz/Video-Game/issues/1514
[#1515]: https://github.com/BigOleHealz/Video-Game/issues/1515
[#1516]: https://github.com/BigOleHealz/Video-Game/issues/1516
[#1517]: https://github.com/BigOleHealz/Video-Game/issues/1517
[#1518]: https://github.com/BigOleHealz/Video-Game/issues/1518
[#1519]: https://github.com/BigOleHealz/Video-Game/issues/1519
[#1520]: https://github.com/BigOleHealz/Video-Game/issues/1520
[#1521]: https://github.com/BigOleHealz/Video-Game/issues/1521
[#1522]: https://github.com/BigOleHealz/Video-Game/issues/1522
[#1523]: https://github.com/BigOleHealz/Video-Game/issues/1523
[#1524]: https://github.com/BigOleHealz/Video-Game/issues/1524
[#1525]: https://github.com/BigOleHealz/Video-Game/issues/1525
[#1526]: https://github.com/BigOleHealz/Video-Game/issues/1526
[#1527]: https://github.com/BigOleHealz/Video-Game/issues/1527
[#1528]: https://github.com/BigOleHealz/Video-Game/issues/1528
[#1529]: https://github.com/BigOleHealz/Video-Game/issues/1529
[#1530]: https://github.com/BigOleHealz/Video-Game/issues/1530
[#1531]: https://github.com/BigOleHealz/Video-Game/issues/1531
[#1532]: https://github.com/BigOleHealz/Video-Game/issues/1532
[#1533]: https://github.com/BigOleHealz/Video-Game/issues/1533
[#1534]: https://github.com/BigOleHealz/Video-Game/issues/1534
[#1535]: https://github.com/BigOleHealz/Video-Game/issues/1535
[#1536]: https://github.com/BigOleHealz/Video-Game/issues/1536
[#1537]: https://github.com/BigOleHealz/Video-Game/issues/1537
[#1538]: https://github.com/BigOleHealz/Video-Game/issues/1538
[#1539]: https://github.com/BigOleHealz/Video-Game/issues/1539
[#1540]: https://github.com/BigOleHealz/Video-Game/issues/1540
[#1541]: https://github.com/BigOleHealz/Video-Game/issues/1541
[#1542]: https://github.com/BigOleHealz/Video-Game/issues/1542
[#1543]: https://github.com/BigOleHealz/Video-Game/issues/1543
[#1544]: https://github.com/BigOleHealz/Video-Game/issues/1544
[#1545]: https://github.com/BigOleHealz/Video-Game/issues/1545
[#1546]: https://github.com/BigOleHealz/Video-Game/issues/1546
[#1547]: https://github.com/BigOleHealz/Video-Game/issues/1547
[#1548]: https://github.com/BigOleHealz/Video-Game/issues/1548
[#1549]: https://github.com/BigOleHealz/Video-Game/issues/1549
[#1551]: https://github.com/BigOleHealz/Video-Game/issues/1551
[#1552]: https://github.com/BigOleHealz/Video-Game/issues/1552
[#1553]: https://github.com/BigOleHealz/Video-Game/issues/1553
[#1554]: https://github.com/BigOleHealz/Video-Game/issues/1554
[#1555]: https://github.com/BigOleHealz/Video-Game/issues/1555
[#1556]: https://github.com/BigOleHealz/Video-Game/issues/1556
[#1557]: https://github.com/BigOleHealz/Video-Game/issues/1557
[#1558]: https://github.com/BigOleHealz/Video-Game/issues/1558
[#1559]: https://github.com/BigOleHealz/Video-Game/issues/1559
[#1584]: https://github.com/BigOleHealz/Video-Game/issues/1584
[#1585]: https://github.com/BigOleHealz/Video-Game/issues/1585
[#1586]: https://github.com/BigOleHealz/Video-Game/issues/1586
[#1587]: https://github.com/BigOleHealz/Video-Game/issues/1587
[#1588]: https://github.com/BigOleHealz/Video-Game/issues/1588
[#1589]: https://github.com/BigOleHealz/Video-Game/issues/1589
[#1590]: https://github.com/BigOleHealz/Video-Game/issues/1590
[#1591]: https://github.com/BigOleHealz/Video-Game/issues/1591
[#1592]: https://github.com/BigOleHealz/Video-Game/issues/1592
[#1593]: https://github.com/BigOleHealz/Video-Game/issues/1593
[#1594]: https://github.com/BigOleHealz/Video-Game/issues/1594
[#1595]: https://github.com/BigOleHealz/Video-Game/issues/1595
[#1596]: https://github.com/BigOleHealz/Video-Game/issues/1596
[#1597]: https://github.com/BigOleHealz/Video-Game/issues/1597
[#1598]: https://github.com/BigOleHealz/Video-Game/issues/1598
[#1599]: https://github.com/BigOleHealz/Video-Game/issues/1599
[#1600]: https://github.com/BigOleHealz/Video-Game/issues/1600
[#1601]: https://github.com/BigOleHealz/Video-Game/issues/1601
[#1602]: https://github.com/BigOleHealz/Video-Game/issues/1602
[#1603]: https://github.com/BigOleHealz/Video-Game/issues/1603
[#1604]: https://github.com/BigOleHealz/Video-Game/issues/1604
[#1606]: https://github.com/BigOleHealz/Video-Game/issues/1606
[#1607]: https://github.com/BigOleHealz/Video-Game/issues/1607
[#1608]: https://github.com/BigOleHealz/Video-Game/issues/1608
[#1609]: https://github.com/BigOleHealz/Video-Game/issues/1609
[#1610]: https://github.com/BigOleHealz/Video-Game/issues/1610
[#1611]: https://github.com/BigOleHealz/Video-Game/issues/1611
[#1612]: https://github.com/BigOleHealz/Video-Game/issues/1612
[#1613]: https://github.com/BigOleHealz/Video-Game/issues/1613
[#1614]: https://github.com/BigOleHealz/Video-Game/issues/1614
[#1615]: https://github.com/BigOleHealz/Video-Game/issues/1615
[#1616]: https://github.com/BigOleHealz/Video-Game/issues/1616
[#1617]: https://github.com/BigOleHealz/Video-Game/issues/1617
[#1618]: https://github.com/BigOleHealz/Video-Game/issues/1618
[#1619]: https://github.com/BigOleHealz/Video-Game/issues/1619
[#1620]: https://github.com/BigOleHealz/Video-Game/issues/1620
[#1621]: https://github.com/BigOleHealz/Video-Game/issues/1621
[#1622]: https://github.com/BigOleHealz/Video-Game/issues/1622
[#1623]: https://github.com/BigOleHealz/Video-Game/issues/1623
[#1624]: https://github.com/BigOleHealz/Video-Game/issues/1624
[#1625]: https://github.com/BigOleHealz/Video-Game/issues/1625
[#1626]: https://github.com/BigOleHealz/Video-Game/issues/1626
[#1627]: https://github.com/BigOleHealz/Video-Game/issues/1627
[#1628]: https://github.com/BigOleHealz/Video-Game/issues/1628
[#1629]: https://github.com/BigOleHealz/Video-Game/issues/1629
[#1630]: https://github.com/BigOleHealz/Video-Game/issues/1630
[#1631]: https://github.com/BigOleHealz/Video-Game/issues/1631
[#1632]: https://github.com/BigOleHealz/Video-Game/issues/1632
[#1633]: https://github.com/BigOleHealz/Video-Game/issues/1633
[#1634]: https://github.com/BigOleHealz/Video-Game/issues/1634
[#1644]: https://github.com/BigOleHealz/Video-Game/issues/1644
[#1645]: https://github.com/BigOleHealz/Video-Game/issues/1645
[#1646]: https://github.com/BigOleHealz/Video-Game/issues/1646
[#1647]: https://github.com/BigOleHealz/Video-Game/issues/1647
[#1648]: https://github.com/BigOleHealz/Video-Game/issues/1648
[#1637]: https://github.com/BigOleHealz/Video-Game/issues/1637
[#1679]: https://github.com/BigOleHealz/Video-Game/issues/1679
