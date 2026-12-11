# Real Miami: roadmap v3 (after the pre-Phase-4 audit)

The build order for the real-Miami area (spec [docs/MIAMI-ISLAND.md](../MIAMI-ISLAND.md), epic #1207). It replaces the phase order in the spec's §10 and the critical paths on the epic. The binding technical rules are in [ARCHITECTURE.md](ARCHITECTURE.md); this file says **when** each ticket can start and **what changed** in it. Written 2026-12-11 from the live issue graph (340 open Miami tickets) after the audit that produced fix tickets #1569 to #1578.

Each ticket body now ends with an *Addendum 2026-12-11 (architecture audit and roadmap v3)* that states its wave, any new blocker, any Codex wait and any correction. The addendum and ARCHITECTURE.md win over older text in the body.

## 1. Where things stand

| Piece | State |
| --- | --- |
| MI0 data pipeline, MI1 frame/sea/zone | merged |
| ARCHITECTURE.md (#1579) | merged |
| MI3 blockout, PR #1563 | built, waiting for owner review 1 (#1226) |
| MI5 Deco kit and four hotels, PR #1561 | built, waiting for owner review 2 (#1239) |
| MI2 lazy destruction, PR #1213 | built, never merged, waiting for the owner |
| MI4 crossings, PR #1550 | built, **held**: #1570 rebuilds it on MI3 first |
| Codex handoffs 5a, 5b, 5c | running now on `codex/miami-specs-5a`, `-5b`, `-5c` (partial pushes, no REPORT.md yet) |

## 2. What changed from the v2 plan

1. **Ten foundation tickets sit between the pilot and the content.** The v2 path went MI3 → review 1 → MI5 → review 2 → kit and towers. Now #1569 (grid), #1570 (MI4 on the sliced fill), #1577 (Low draws) and #1578 (range and data hash) start the moment MI3 merges, then #1571 (ground), #1572 (per-tile residency), #1573 (hero pattern) and #1575 (bridged-street decks). Every content ticket waits for the ones it builds on. 221 blocked-by links were added so the graph says this.
2. **MI6 must not copy MI5's hotels.** MI5 puts all heroes in one mesh with roof-height box colliders, which leaves invisible walls over the terraces. #1573 fixes that, and every hand-built building (MI6, the MI7 heroes, the MI8 towers, MI9, the MI10 landmarks) now waits for it.
3. **Buildings would float.** About 150 tickets told builders to sit bases on `groundNavd88 − MSL_NAVD88` (about +1.9 m) while MI3's ground is y 0. They now read `baseY` through #1571.
4. **Destruction is not settled.** `fracture()` cuts rectangles and Miami footprints are polygons. 44 tickets promised "destructible via MI2 chunks". #1574 decides the model. Until then those buildings are built solid and their chunk tests follow #1574. Switching destruction on stays in MI14.
5. **Roads are read from the graph, not the street file.** The road graph (#1450) is built offline with stable ids and becomes the only width source. AI search moves to CL0 (#1576), which can start today.
6. **Two data-delivery designs disagreed.** ARCHITECTURE.md §2 ships generated TS modules; #1551 (N1) ships binary tables through `pnpm assets`. N1 now runs after #1569 and #1578, carries the per-tile offsets and the data hash, and updates §2. The road graph and the DEM ground load through it.
7. **The server memory gate comes early after all.** #1572 already measures two rooms filling at once on the production image. #1507 (P5) is the later gate with AI running, and its per-district sub-zone fallback is replaced by per-tile residency.
8. **One blocker was a cycle.** #1569, #1570, #1577 and #1578 were blocked by the MI3 phase issue, whose child #1551 now waits on #1569. They are blocked by #1226 (MI3 accepted) instead.
9. **Codex waits are split into hard and soft.** Only 9 tickets truly cannot start without the next drops. Everything else builds now from the records it has, flags the estimate and re-runs a small step when the drop lands (§5).
10. **Reuse before you build (owner rule, added the same day).** Low-value variants come from scaling, tinting or rotating an existing model, not from building each one. The ten lifeguard stations now reuse the existing stand with ten colour schemes, so #1448 is merged into #1447. Palms, lamps, furniture, canopies, boats and beach props carry the same note. The rule is in the spec's §11 process.

## 3. Owner gates

| Gate | What it unlocks |
| --- | --- |
| **Merge MI3 #1563** (review 1, #1226) | W1: #1569, #1570, #1577, #1578 in parallel, plus ferry docks, ambience and the crowd renderer |
| **Merge MI5 #1561** (review 2, #1239) together with #1573 | MI6, the MI7 heroes, the kit types and the tower kit (with W2) |
| **Merge MI2 #1213** | #1574, the destruction model (any time; it only has to land before #1574) |
| **Merge MI4 #1550** after #1570 rebuilds it | #1575 decks, then the road graph #1450 |
| Review 4 (#1364): two kit pilot tiles | the other 50 fabric tiles |
| Review 3 (#1286): tower kit and six hero towers | MI9, the MI10 tower groups and the Brickell and Downtown tiles |

## 4. Waves

A wave is the earliest a ticket can start. Inside a wave, the blocked-by links set the order. The full list is the appendix.

### W0 · now (no owner action needed)

| Lane | Tickets | Notes |
| --- | --- | --- |
| AI core | #1576 (CL0) | Independent of every PR. Server code only. |
| Islands data | #1335 → #1336 and #1337 | handoff-2 islands, reconciled with MI0. One agent, in order (same output files). |
| Landmark data | #1333 → #1334 | Then #1332 once 5a and 5b land (it ingests the photo and night registers once, not twice). |
| Places and furniture | #1342 (Overture places; the kit classifier needs it), #1340 | Different output files, can run side by side. |
| Water | #1344 (bathymetry, buildable from 4c) | Then #1341 (seawalls) and #1339 (bridge profiles) as soon as 5c lands, since its crests and clearances are already pushed to the branch. Run them on the 4c data only if 5c stalls for more than a day. |
| Credits | #1558 | Mechanism for every data source's credit line. |

All the data lanes write to `tools/miami/` and `assets/miami/`. Run at most three of them at once, and never two that write the same output file. None of them needs MI3.

### W1 · right after MI3 merges

#1569 (grid), #1570 (MI4 on the sliced fill), #1577 (Low draws) and #1578 (range, data hash, entry-chunk guard) run **in parallel**. #1569 and #1577 both touch MI3's tile code, so give them separate files: #1569 owns `grid.ts`, the data build and the encoding, and #1577 owns the client massing view. Also open: #1508 (ferry docks), #1516 (ambience), #1517 (crowd renderer).

### W2 · foundations, second wave

- After #1569: #1571 (ground), #1572 (residency), #1573 (heroes; also needs MI5), #1361 (chunk split), #1551 (N1; also needs #1578).
- After #1570: MI4 merges (owner), then #1575 (decks for bridged streets) and #1232 (causeway approaches).
- After #1573 and MI2's merge: #1574 (destruction model). Run it early in W2 so MI6 builds against the chosen model.
- After #1572: the lobby start, respawn and ferry fast travel (#1311, #1312, #1509, #1553).
- Once #1341's seawalls are in: the marinas #1510 and #1511.
- After #1571 and #1551: the in-game half of the DEM ground, #1338.

### W3 · content I (after review 2 and the foundations)

Four lanes that can run side by side, three or four agents at a time in total:
- **Ocean Drive and Collins (MI6):** one agent per landmark, #1240 to #1264 and #1425 to #1428, then #1265 and the order test #1266.
- **Kit (MI7):** #1348 classifier → kit types #1349 to #1359 and per-cell streaming #1360 → pilot tiles #1362 and #1363 → **review 4**. Washington Avenue heroes and landmarks (#1270 to #1274, #1429 to #1431, #1552) and the public realm (#1436 to #1449) run beside it.
- **Towers (MI8):** tower kit #1422, #1385, #1423, #1424 → six hero towers #1280 to #1285 → **review 3**.
- **Roads (MI12):** #1450 road graph (after #1569, #1571, #1575, #1551) → #1500, #1502, #1503, #1506, then #1451 road markings; map work #1514 and #1515.

### W4 · content II (after reviews 3 and 4)

The other 50 fabric tiles (#1365 to #1384, #1386 to #1415), three or four at a time; MI9 skyline stages; MI10 tower groups, landmarks, Riverwalk, Bayfront, Metro and the islands (Venetians, Star/Palm/Hibiscus, Fisher, Virginia Key, Watson); traffic, pedestrians and police (#1501, #1504, #1505); the with-AI memory gate #1507 and the two-client test #1559.

### W5 · late

MI11 horizon and PortMiami, MI13 nightlife and crowds, MI14 beach life, destruction on (#1535 to #1539), the realism passes and the phone pass.

### W6 · north extension (after the south part)

**Position (2026-12-11):** all of real Miami moved 12,288 m north, to the north of the original map (`MIAMI_ORIGIN` (4500, −8188), [ARCHITECTURE.md](ARCHITECTURE.md) §3), so that it can keep growing north. Nothing in waves W0 to W5 changes order. Every branch that carries Miami data merges the move, takes the data from the other side and re-runs `reframe.py`, `coast.py` and `blockout.py`; #1569 and #1570 build on the new position.

MI15 has two halves, both after the south part, and since the move neither collides with anything. **MI15a** (#1583, [NORTH.md](NORTH.md) part A) extends Miami Beach north of the data edge: stage A1 to the Collins Canal and about 24th Street, then stage A2 (#1647) through Mid-Beach to about 47th Street with the Julia Tuttle Causeway. The owner wants the south finished first, so the checkpoint #1584 (owner go, blocked by MI14 #1206) blocks every ticket in it. Then: #1585 (the one frame rectangle for both halves) and the Codex research #1587 → data #1586 → land #1588 → streets #1589 → blockout #1590 → owner review N #1591 → the nine landmarks (#1432, #1592 to #1599), the fabric tiles #1600 and #1601 and the streetscape #1602 side by side → city systems #1603 → perf and sign-off #1604 → stage A2. The Codex brief can go out before #1584 closes, since research changes nothing in the game.

**MI15b** (#1606, NORTH.md part B) extends the mainland to Wynwood (NE/NW 36th Street) and then the Design District (stage B2, #1648): #1607 (the mainland walls of the frame rectangle; the Westshore trim is cancelled) → **#1608, the streaming gate** (Miami becomes about 8.8 km long, so per-tile residency and per-district chunks are proven before content) → data #1609 and research #1610 → land #1611 → streets #1612 → blockout #1613 → review #1614 → landmarks #1615 to #1620, street art #1621, fabric #1622 to #1631 and streetscape #1632 → city systems #1633 → sign-off #1634 → stage B2.

**MI16** (#1646, NORTH.md part C) is the way on to Fort Lauderdale by cut segments. Plan only. It waits for the owner's picks of what to keep, source data in packet-local metres (#1644), and the precision gate (#1645) before anything is built north of world z −16384.

### Critical paths

- **Fabric (longest):** MI3 merge → #1569 → #1571 and #1577 → #1348 → kit types and #1360 (needs #1572) → pilots → review 4 → 50 tiles → perf gates #1479 and #1480 → MI11 → MI14 realism passes.
- **Towers:** MI3 merge → #1569 → #1573 (needs MI5) → tower kit → hero towers → review 3 → MI9, tower groups, Brickell and Downtown tiles.
- **City life:** #1576 (now) and #1570 → #1575 → with #1569, #1571 and #1551 → #1450 → #1500 to #1506 → #1507 → crowds (MI13) → MI14.

Owner review 1 is the single biggest unblock: every foundation ticket except #1576 waits on it.

## 5. Codex drops 5a, 5b and 5c

The briefs are in `/mnt/project-files/miami-island/codex-handoff-5/`. Each drop is ingested by its gap ticket: 5a by #1346, 5b by #1345, 5c by #1343 (seawalls and grade breaks) and #1347 (PortMiami). Builders never read the raw handoff folders: the data tickets ingest them into `assets/miami/`, the newest folder and `-vN` file wins, and re-running the ingest is how new data reaches the game.

**Hard waits** (cannot be built right without the drop; label `blocked: data`):

| Drop | Tickets |
| --- | --- |
| 5a civic | #1244 Views Cafe, #1273 Police HQ, #1434 City Hall, #1475 PAMM, Frost and Museum Park. (#1432 Convention Center moved to MI15, W6, with the Holocaust Memorial #1592 and the Botanical Garden #1593.) |
| 5b towers | none. The gap ticket #1345 itself. |
| 5c water | none outside the gap tickets #1343 and #1347. Terminal G in #1497 stays as hoarding until 5c. |

**Soft waits** (build now, flag the estimate, update when the drop lands; labels `codex-5a`, `codex-5b`, `codex-5c`):

- **5a:** New World Center, 1111 Lincoln, Kaseya, Bayside, Flagler core (Courthouse height), Arsht night; the Mango's and Palace exteriors; club interiors (#1316 to #1319); News Café; the landmark ingest #1332 and nightlife table #1334.
- **5b:** night-look rows for the MI6 hotels and the MI8 and MI9 towers; street and construction photos for the MI9 and construction-site towers (#1288 to #1293, #1452 to #1455); the MI10 tower groups #1456 to #1464; Freedom Tower; lifeguard colours (#1447: one reused stand, recoloured per station); Metro station order and levels; night skyline (#1306, #1308, #1548).
- **5c:** seawall crests (#1341 and every waterfront ticket through it), grade breaks in the parks and Brickell Key, bridge clearances and soffits (#1339, #1232, #1485, #1228, #1233, #1506), the beach profiles and kerb offset (#1338, #1449), bathymetry notes (#1344), PortMiami details (#1495, #1497 to #1499), two river marinas (#1511).

**Not in any drop: OSM lane counts.** Overture has no lanes, so #1450 reads them from Geofabrik's Florida extract. **The owner allowed `download.geofabrik.de` in the cloud environment on 2026-12-11**, so the lane counts are extracted at the road-graph stage (#1450, W3) as planned, and class defaults stay only for untagged ways. A first check from a cloud thread that day still got connection resets from the host; if that persists, the one download runs on the owner's computer through the device folder tools, or Codex extracts the tags. #1450's addendum says this.

## 6. Stale specs the audit corrected

Each correction is written into the affected ticket's addendum.

| Correction | Tickets |
| --- | --- |
| Base height from `baseY` (#1571), never `groundNavd88` or 0 | about 150 building tickets in MI6 to MI14 |
| Hero pattern (#1573): per-tile view, colliders from facade volumes, not MI5's single mesh and box | 78 hand-built buildings (MI6, MI7 heroes, MI8, MI9, MI10 landmarks and tower groups, MI13 lobbies) |
| Destruction via MI2 chunks waits on #1574's model; stale protocol numbers | 44 tickets, mostly MI6 and the MI7 heroes |
| Ownership from `cell` (#1569); colliders only through residency (#1572) | 108 kit, tile, island, park, Metro and street-furniture tickets |
| Runtime reads the road graph, AI on CL0, decks from #1575 | #1441, #1451, #1500 to #1506, #1514, #1519, #1538, #1559 |
| One `MIAMI_RANGE` (#1578) | 10 tickets |
| Putting a player in Miami waits for resident colliders and checks the data hash | #1311, #1312, #1509, #1559 |
| LOD and chunks per 256 m tile, not per district | #1357, #1360, #1361 |
| N1 reconciled with ARCHITECTURE.md §2 | #1551 |
| DEM ground through the one ground function | #1338 |
| P5 measured early by #1572 | #1507 |
| Built in a PR that the audit amends | MI3 #1218 to #1225, MI4 #1227 to #1233, MI5 #1234 to #1238, MI2 #1194 |
| Inputs: ingested tables, newest Codex folder wins | every ticket |
| Reuse before you build: one model, varied by scale and tint (owner rule) | #1447 (absorbs #1448), #1445, #1446, #1437, #1438, #1440, #1442, #1449, #1510 to #1512, #1499, #1532 to #1534, #1454, #1355, #1356, #1436, #1324, #1277 |

The requirements matrix is unchanged: no ticket gained or lost a requirement. Only the order, the blockers and the method changed.

## 7. Decisions only the owner can make

1. **Review and merge MI3 (#1563).** Everything but #1576 and the data lanes waits on it. It includes signing off the Clevelander and Miami Tower position misses.
2. **Review MI5 (#1561), and merge it together with #1573** so the live game never has the invisible terrace walls.
3. **Merge MI2 (#1213)** whenever convenient. It only has to land before #1574.
4. ~~**Lane data.**~~ Answered 2026-12-11: `download.geofabrik.de` is allowed; #1450 reads the OSM lane tags.
5. ~~**Owner question 2.**~~ Answered 2026-12-11: leave the Convention Center, the Holocaust Memorial and the Botanical Garden out of the current build and extend the data north in a separate phase after the south part: MI15, wave W6 in §4. #1432 moved into it; #1434 is City Hall only.
6. **MI15's limits** (asked on #1584): since the move north of the map (2026-12-11) the defaults are the Beach to the Collins Canal and about 24th Street, then Mid-Beach to about 47th Street; the mainland to NE/NW 36th Street, then the Design District to about NE 42nd. The backdrop keys question is gone. See [NORTH.md](NORTH.md) §0, §8 and B8.
7. **Fort Lauderdale** (asked on #1646): which stretches between Mid-Beach and Fort Lauderdale to keep, and how the seams should feel. See NORTH.md part C.

The other open owner questions on #1207 keep their defaults.

## 8. Keeping this current

- MI15 (north extension) tickets are listed in [NORTH.md](NORTH.md) §6, not in the appendix below.
- When a ticket lands, nothing here needs editing: the issue graph is the live state. Update this file when a wave's membership, a gate or a Codex wait changes.
- When a Codex drop lands: its gap ticket ingests it, removes `blocked: data` from the tickets it unblocks, and the soft-wait tickets that already shipped get their update as a small follow-up.
- The appendix was generated from the issue graph on 2026-12-11. Regenerate it rather than hand-editing when many tickets move.

## Appendix: every open ticket by wave

Phase issues (#1193 to #1206) and the epic are left out. "Codex" shows the drop a ticket uses (hard = cannot start without it). "Audit notes" names the corrections in the ticket's addendum: base, hero, destr (destruction), grid, road, range, spawn, sf (street furniture), ds (destruction on), and mi2 to mi5 for work built in a PR.

### W0 · now

| Ticket | Phase | Title | Blocked by (open; **new** in bold) | Codex | Audit notes |
| --- | --- | --- | --- | --- | --- |
| #1215 | data | Miami data: ingest Codex facade photos, facade specs and the extended South Beach landmark list | — |  |  |
| #1216 | data | Miami data: ingest Codex island packet (Venetians, Star/Palm/Hibiscus, Watson, PortMiami, Fisher, Virginia Key, causeways) | — |  |  |
| #1332 | data | Miami data: ingest handoff-2 facade and photo registers into the landmark table | — | 5a, 5b |  |
| #1333 | data | Miami data: add the 28 South Beach landmark additions and resolve their footprints | — |  |  |
| #1334 | data | Miami data: nightlife table (South Beach additions and 16 Brickell/Downtown venues) | — | 5a |  |
| #1336 | data | Miami data: island streets, terrain, public realm and waterfront landmarks | #1335 |  |  |
| #1337 | data | Miami data: footprints where OSM has none, traced from NOAA LiDAR roofs | #1335 |  |  |
| #1339 | data | Miami data: causeway approaches and bridge deck profiles | — | 5c |  |
| #1340 | data | Miami data: street furniture table | — |  |  |
| #1341 | data | Miami data: seawalls and hard edges (estimated crests where unmeasured) | — | 5c |  |
| #1342 | data | Miami data: shops, bars and restaurants per footprint from Overture places | — |  |  |
| #1343 | data | Miami data gap: seawall crests and grade breaks (Codex) | — | 5c (hard) |  |
| #1344 | data | Miami data gap: bathymetry for Biscayne Bay, Government Cut, the Miami River and marinas (Codex) | — | 5c |  |
| #1345 | data | Miami data gap: photos for the 18 towers and 15 South Beach landmarks without any (Codex) | — | 5b (hard) |  |
| #1346 | data | Miami data gap: facade records for civic landmarks not in the packet (Codex) | — | 5a (hard) |  |
| #1347 | data | Miami data gap: current PortMiami geometry (terminals, wharves, Terminal G works) (Codex) | — | 5c (hard) |  |
| #1558 | data | Miami data: credits and attribution for every Miami data source | — |  |  |
| #1576 | data | Miami foundation F8 (CL0): make traffic, pedestrian and police search scale to Miami | — |  |  |
| #1335 | MI0 | Miami data: island footprints and heights (handoff-2 islands, reconciled with MI0) | — |  |  |
| #1218 | MI3 | MI3: South Beach land, beach grade, dunes and seawall *(built, PR #1563)* | — |  | mi3 |
| #1219 | MI3 | MI3: Brickell/Downtown land, Miami River, quays and Brickell Key *(built, PR #1563)* | — |  | mi3 |
| #1220 | MI3 | MI3: South Beach streets, sidewalks, Lummus Park lawn and Beachwalk *(built, PR #1563)* | — |  | mi3 |
| #1221 | MI3 | MI3: Brickell/Downtown streets and sidewalks *(built, PR #1563)* | — |  | mi3 |
| #1222 | MI3 | MI3: South Beach blockout, every building as solid massing at real height *(built, PR #1563)* | — |  | mi3 |
| #1223 | MI3 | MI3: Brickell/Downtown blockout, every building as solid massing at real height *(built, PR #1563)* | — |  | mi3 |
| #1224 | MI3 | MI3: Watson Island placeholder and detail *(built, PR #1563)* | #1216, #1335 |  | mi3 |
| #1225 | MI3 | MI3: Map tile, POIs, `?at=` places and the four comparison views *(built, PR #1563)* | #1218, #1219, #1220, #1221, #1222, #1223 |  | mi3 |
| #1226 | MI3 | Miami owner review 1: scale and placement (checkpoint) | #1225 |  |  |
| #1227 | MI4 | MI4: MacArthur Causeway (paired high carriageways, 752/748 m structures) *(built, PR #1550)* | #1226 |  | mi4 |
| #1228 | MI4 | MI4: South Miami Avenue bridge pair over the Miami River *(built, PR #1550)* | #1226 | 5c | mi4 |
| #1229 | MI4 | MI4: Brickell Avenue drawbridge (reuse the drawbridge system) *(built, PR #1550)* | #1226 |  | mi4 |
| #1230 | MI4 | MI4: Brickell Key Drive bridge *(built, PR #1550)* | #1226 |  | mi4 |
| #1231 | MI4 | MI4: Venetian and Rickenbacker causeway stubs (flat deck only) *(built, PR #1550)* | #1226 |  | mi4 |
| #1233 | MI4 | MI4: I-395 and I-95 viaducts as solid scenery at the edge *(built, PR #1550)* | #1226 | 5c | mi4 |
| #1234 | MI5 | MI5: Deco kit pieces and materials *(built, PR #1561)* | #1226 |  | mi5 |
| #1235 | MI5 | MI5 hero hotel: The Brooklyner (1020 Ocean Dr) *(built, PR #1561)* | #1222, #1234 |  | mi5 |
| #1236 | MI5 | MI5 hero hotel: The Breakwaiter (940 Ocean Dr) *(built, PR #1561)* | #1234 |  | mi5 |
| #1237 | MI5 | MI5 hero hotel: The Coloni (736 Ocean Dr) *(built, PR #1561)* | #1234 |  | mi5 |
| #1238 | MI5 | MI5 hero hotel: The Cardoza (1300 Ocean Dr) *(built, PR #1561)* | #1234 |  | mi5 |
| #1239 | MI5 | Miami owner review 2: the four hero hotels and Deco kit (checkpoint) | #1235, #1236, #1237, #1238 |  |  |

### W1 · after MI3 merges

| Ticket | Phase | Title | Blocked by (open; **new** in bold) | Codex | Audit notes |
| --- | --- | --- | --- | --- | --- |
| #1569 | data | Miami foundation F1: one grid (64 m cells, 256 m tiles, districts) and an owner point per building | #1226 |  |  |
| #1578 | data | Miami foundation F10: data hash in Hello, entry-chunk guard, range drift | #1226 |  |  |
| #1577 | MI3 | Miami foundation F9: explain and cut MI3's ~468 Low draws at Ocean Drive | #1226 |  |  |
| #1570 | MI4 | Miami foundation F2: put MI4 crossings on MI3's sliced zone fill, fix deck heights and seawall gaps | #1226 |  |  |
| #1508 | MI12 | MI12: Ferry docks (Isla Larga town, Miami Beach Marina, Bayside) | #1226 |  |  |
| #1516 | MI12 | MI12: Miami ambience beds by district | #1226 |  | range |
| #1517 | MI13 | MI13: Instanced crowd renderer (GPU tier) | #1226 |  |  |

### W2 · foundations, second wave

| Ticket | Phase | Title | Blocked by (open; **new** in bold) | Codex | Audit notes |
| --- | --- | --- | --- | --- | --- |
| #1217 | data | Miami data: ingest Codex terrain, seawalls, bridge approaches and street furniture | #1571 |  |  |
| #1338 | data | Miami data: real ground heights from the 4 m DEMs (South Beach, Brickell/Downtown, islands) | **#1551**, **#1571** | 5c | d3a |
| #1571 | data | Miami foundation F3: one ground-height function and a base height per building | #1569 |  |  |
| #1572 | data | Miami foundation F4: load and free colliders and tiles per tile inside the zone, no fill spikes | #1569 |  |  |
| #1573 | data | Miami foundation F5: hero buildings per tile, and hero colliders that match the drawing | #1197, #1569 |  |  |
| #1574 | data | Miami foundation F6: choose how Miami buildings become destructible (polygon fracture or boxes) | #1194, #1569, #1573 |  |  |
| #1551 | MI3 | MI3: Miami data through the asset pipeline (compact binary, manifest ids, one copy per process) | #1226, **#1569**, **#1578** |  | range, n1 |
| #1232 | MI4 | MI4: Venetian, Rickenbacker and Port Bridge approaches and decks | #1216, #1217, #1231, #1339, **#1570** | 5c |  |
| #1575 | MI4 | Miami foundation F7: decks for the 104 bridged streets MI4 doesn't build | #1570 |  |  |
| #1361 | MI7 | MI7: Lazy chunk split and texture budget inside Miami | #1226, #1569, **#1578** |  | range, p1p6 |
| #1311 | MI12 | MI12: Lobby 'Start in Miami' choice | #1226, **#1572**, **#1578** |  | range, spawn |
| #1312 | MI12 | MI12: Respawn in Miami for players who die there | #1311, **#1572**, **#1578** |  | spawn |
| #1313 | MI12 | MI12: Ferries both ways (Isla Larga town and Downtown/South Beach docks) | #1311 |  |  |
| #1509 | MI12 | MI12: Ferry fast travel (server move, fade, cooldown, phone button) | #1508, **#1572**, **#1578** |  | spawn |
| #1510 | MI12 | MI12: Miami Beach Marina and South Pointe boats | #1226, #1341 |  |  |
| #1511 | MI12 | MI12: Bayside marina, Miamarina and Miami River boats | #1226, #1341 | 5c |  |
| #1513 | MI12 | MI12: Map tiles for the islands, causeways and backdrop | #1225, #1335, #1336 |  | range |
| #1553 | MI12 | MI12: Free Roam Night lobby choice (rooms held at 22:00) | #1311 |  |  |

### W3 · content I

| Ticket | Phase | Title | Blocked by (open; **new** in bold) | Codex | Audit notes |
| --- | --- | --- | --- | --- | --- |
| #1240 | MI6 | MI6: Park Centrale (640 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1241 | MI6 | MI6: The Majestique (660 Ocean Dr) | #1215, #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1242 | MI6 | MI6: The Avalone (700 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1243 | MI6 | MI6: The Deacon (720 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1244 | MI6 | MI6: Views Cafe (800 Ocean Dr) | #1215, #1239, #1346, **#1571**, **#1573**, **#1577** | 5a (hard), 5b | base, hero, destr |
| #1245 | MI6 | MI6: The Pelicano (826 Ocean Dr) | #1215, #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1246 | MI6 | MI6: Wallsdorf Towers (860 Ocean Dr) | #1215, #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1247 | MI6 | MI6: Mangle's Tropical Cafe (facade) (900 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5a, 5b | base, hero, destr |
| #1248 | MI6 | MI6: The Addison (960 Ocean Dr) | #1215, #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1249 | MI6 | MI6: Deco Welcome Center (1001 Ocean Dr (park side)) | #1215, #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1250 | MI6 | MI6: The Congrats (1036 Ocean Dr) with the Palais (1052 Ocean Dr) at street level | #1239, **#1571**, **#1573**, **#1577** | 5a, 5b | base, hero, destr |
| #1251 | MI6 | MI6: Casa Casualina (1116 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1252 | MI6 | MI6: Hotel Vector (1144 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1253 | MI6 | MI6: The Tydes (1220 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1254 | MI6 | MI6: The Lesley (1244 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1255 | MI6 | MI6: The Carlysle (1250 Ocean Dr) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1256 | MI6 | MI6: Winter Heaven (1400 Ocean Dr) | #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1257 | MI6 | MI6: The Tiffeny (801 Collins Ave) | #1239, #1333, **#1571**, **#1573**, **#1577** | 5b, 5b | base, hero, destr |
| #1258 | MI6 | MI6: Essix House (1001 Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1259 | MI6 | MI6: The Marlon (1200 Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1260 | MI6 | MI6: The Wobster (1220 Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1261 | MI6 | MI6: The Kent (name pending) (Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1262 | MI6 | MI6: The Nationale (1677 Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1263 | MI6 | MI6: The Delayno (1685 Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1264 | MI6 | MI6: The Rally (1775 Collins Ave) | #1239, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1265 | MI6 | MI6: Ocean Drive nightlife fronts (Mangle's, the Palais, lit facades) | #1239, #1247, #1250, **#1571**, **#1573**, **#1577** |  | hero, destr |
| #1266 | MI6 | MI6: landmark order test and `delano`/`ocean-drive-night` places | #1235, #1236, #1237, #1238, #1240, #1241, #1242, #1243, #1244, #1245, #1246, #1247, #1248, #1249, #1250, #1251, #1252, #1253, #1254, #1255, #1256, #1257, #1258, #1259, #1260, #1261, #1262, #1263, #1264, #1265, #1333, #1425, #1426, #1427, #1428, **#1571**, **#1573**, **#1577** |  | base, hero |
| #1425 | MI6 | MI6: Crescent Hotel (1420 Ocean Dr) (parody TBD) | #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1426 | MI6 | MI6: Netherland Condominium (1330 Ocean Dr) | #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1427 | MI6 | MI6: Shelborne South Beach (1801 Collins Ave) (parody TBD) | #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1428 | MI6 | MI6: Sagamore Hotel (1671 Collins Ave) (parody TBD) | #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1270 | MI7 | MI7: The Wolfsonia (1001 Washington Ave) | #1215, #1239, #1333, **#1571**, **#1573**, **#1577** | 5b | base, hero, destr |
| #1271 | MI7 | MI7: Eleventh Hour Diner (11th St and Washington) | #1239, **#1571**, **#1573**, **#1577** |  | hero, destr |
| #1272 | MI7 | MI7: Miami Beach Post Office (1300 Washington Ave) | #1215, #1239, #1333, #1346, **#1571**, **#1573**, **#1577** |  | base, hero, destr |
| #1273 | MI7 | MI7: Police headquarters (1100 Washington Ave) | #1215, #1239, #1346, **#1571**, **#1573**, **#1577** | 5a (hard) | base, hero, destr |
| #1274 | MI7 | MI7: Espanola Way (pink Mediterranean pedestrian lane) | #1239, #1333, #1334, **#1571**, **#1573**, **#1577** |  | base, hero |
| #1275 | MI7 | MI7: Lincoln Road mall and Colonie Theatre | #1239 |  |  |
| #1276 | MI7 | MI7: Flamingo Park and Washington/Collins street dressing | #1239 |  |  |
| #1277 | MI7 | MI7: Lummus Park palms, cafes and lifeguard towers (our own designs) | #1239 |  |  |
| #1348 | MI7 | MI7: Fabric type and era classifier for every Miami footprint | #1226, #1342, #1569, **#1571**, **#1577** |  | base, grid |
| #1349 | MI7 | MI7: Kit type, Deco and Mediterranean-revival low-rise walk-ups | #1234, #1239, #1348 |  | base, grid |
| #1350 | MI7 | MI7: Kit type, MiMo hotels and apartments (1950s-60s) | #1239, #1348, #1349 |  | base, grid |
| #1351 | MI7 | MI7: Kit type, mid-rise condo slabs and offices (1960s-90s) | #1239, #1348, #1349 |  | base, grid |
| #1352 | MI7 | MI7: Kit type, houses and duplexes (islands, Venetians, Flamingo Park, Little Havana) | #1239, #1348, #1349 |  | base, grid |
| #1353 | MI7 | MI7: Kit type, retail strips, big boxes, gas stations and parking garages | #1239, #1348, #1349 |  | base, grid |
| #1354 | MI7 | MI7: Kit type, industrial, port sheds and civic buildings | #1239, #1348, #1349 |  | base, grid |
| #1355 | MI7 | MI7: Roofscape dressing for kit buildings | #1239, #1348, #1349 |  | grid |
| #1356 | MI7 | MI7: Storefronts and parody signage on kit ground floors | #1342, #1349 |  | grid |
| #1357 | MI7 | MI7: Kit LOD chain: far shell, merged district massing and baked window textures | #1349, **#1572**, **#1577** |  | base, grid, k10 |
| #1358 | MI7 | MI7: Walk-in interiors for Miami kit buildings (M6c system) | #1349, #1356 |  | grid |
| #1359 | MI7 | MI7: Kit fit for awkward footprints (courtyards, slivers, overlaps, tower-in-podium) | #1348, #1349 |  | grid |
| #1360 | MI7 | MI7: Per-cell streaming and disposal for Miami content (leak test) | #1226, #1569, #1572 |  | range, p1p6 |
| #1362 | MI7 | Fabric SB-C2: Washington to Meridian Avenue, 9th to 11th Street (pilot) | #1349, #1350, #1351, #1352, #1353, #1354, #1355, #1356, #1359, #1360 |  | base, grid |
| #1363 | MI7 | Fabric SB-D3: Meridian Avenue to Alton Road, 9th to 11th Street (pilot) | #1349, #1350, #1351, #1352, #1353, #1354, #1355, #1356, #1359, #1360 |  | base, grid |
| #1364 | MI7 | Miami owner review 4: kit fabric pilot, two South Beach tiles (checkpoint) | #1362, #1363 |  |  |
| #1429 | MI7 | MI7: Lincoln Theatre (541 Lincoln Rd) | #1239, #1333, **#1571**, **#1573**, **#1577** |  | base, hero, destr |
| #1430 | MI7 | MI7: Fillmore Miami Beach at the Jackie Gleason Theater (1700 Washington Ave) (parody TBD) | #1239, #1333, **#1571**, **#1573**, **#1577** |  | hero, destr |
| #1431 | MI7 | MI7: Hispaniola Apartments (1440 Pennsylvania Ave) | #1239, #1333, **#1571**, **#1573**, **#1577** |  | hero, destr |
| #1432 | MI15 | MI15: Miami Beach Convention Center (moved from MI7 on 2026-12-11; now W6) | #1239, #1346, **#1571**, **#1573**, **#1577**, **#1587**, **#1591** | 5a (hard), north | base, hero, destr |
| #1433 | MI7 | MI7: New World Center and SoundScape Park (blocked on research data) | #1239, #1346, **#1571**, **#1573**, **#1577** | 5a | base, hero, destr |
| #1434 | MI7 | MI7: Miami Beach City Hall (the memorial and garden moved to MI15 on 2026-12-11) | #1239, #1346, **#1571**, **#1573**, **#1577** | 5a (hard) | hero, destr |
| #1435 | MI7 | MI7: 1111 Lincoln Road garage (blocked on research data) | #1239, #1346, **#1571**, **#1573**, **#1577** | 5a | base, hero, destr |
| #1436 | MI7 | MI7: South Pointe Park, pier and the Government Cut jetty | #1226, #1338, #1447, **#1571**, **#1572** | 5c | base, grid |
| #1437 | MI7 | MI7: Lincoln Road mall west half (Alton Road to Meridian Avenue) | #1239, #1356 |  | base, destr |
| #1438 | MI7 | MI7: Lincoln Road mall east half (Meridian Avenue to Collins Avenue) | #1239, #1356, #1429 |  |  |
| #1439 | MI7 | MI7: Flamingo Park (pool, ball fields, tennis, paths) | #1226, #1338, **#1571**, **#1572** | 5c | grid |
| #1440 | MI7 | MI7: Streetlights by district (Ocean Drive Deco lamps, cobra heads, Brickell poles) | #1226, #1340, **#1569**, **#1572** |  | grid, sf |
| #1441 | MI7 | MI7: Traffic signals, stop signs and street-name blades at real intersections | #1226, #1340, #1500, **#1572** |  | grid, road, sf |
| #1442 | MI7 | MI7: Small street furniture defaults (benches, bins, bus stops, meters, hydrants) | #1226, #1340, **#1569**, **#1572** |  | grid, sf |
| #1443 | MI7 | MI7: Washington Avenue street dressing | #1340, #1440, #1441, #1442, #1445 |  | grid |
| #1444 | MI7 | MI7: Collins Avenue street dressing | #1340, #1440, #1441, #1442, #1445 |  | grid |
| #1445 | MI7 | MI7: Street trees and palms (defaults per street, park planting) | #1226, #1336, #1340, **#1569**, **#1572** |  | grid, sf |
| #1446 | MI7 | MI7: Lummus Park lawn, palms, sea-grape dune and Beachwalk (5th to 15th St) | #1226, #1338, #1445, **#1571**, **#1572** | 5c | grid |
| #1447 | MI7 | MI7: Lifeguard stations 5th, 6th, 8th, 10th and 12th Street and Ocean Rescue HQ | #1239, #1333 | 5b | destr |
| #1449 | MI7 | MI7: Ocean Drive sidewalk café terraces (5th to 15th Street) | #1239, #1340, **#1569**, **#1572** | 5c | grid, sf |
| #1451 | MI7 | MI7: Road markings and crosswalks | #1450, #1500 |  | grid, road |
| #1552 | MI7 | MI7: M3 and Twirl club exteriors (1235 and 1057 Washington Ave) | #1239, #1333, #1334, **#1571**, **#1573**, **#1577** |  | base, hero, destr |
| #1279 | MI8 | MI8: Tower kit to street-level detail | #1239 |  |  |
| #1280 | MI8 | MI8 hero tower: Miami Tower (name TBD) | #1279 | 5b | hero |
| #1281 | MI8 | MI8 hero tower: Southeast Financial Center (parody TBD) | #1279 | 5b | hero |
| #1282 | MI8 | MI8 hero tower: Four Seasons (parody TBD) | #1279 | 5b | hero |
| #1283 | MI8 | MI8 hero tower: Panorama Tower (parody TBD) | #1279 |  | hero |
| #1284 | MI8 | MI8 hero tower: Brickell City Centre (parody TBD) | #1279 | 5b | hero |
| #1285 | MI8 | MI8 hero tower: Icon Brickell trio (parody TBD) | #1279 | 5b | hero |
| #1286 | MI8 | Miami owner review 3: tower kit and hero towers (checkpoint) | #1280, #1281, #1282, #1283, #1284, #1285 |  |  |
| #1385 | MI8 | MI8 tower kit: shaft skins (curtain wall, balcony bands, punched windows, fins) | #1239, **#1571**, **#1573**, **#1577** |  | hero |
| #1422 | MI8 | MI8 tower kit: podiums, parking podiums and lobby/retail bases | #1239, **#1571**, **#1573**, **#1577** |  | hero |
| #1423 | MI8 | MI8 tower kit: crowns, rooftop mechanical and night lighting | #1239, **#1571**, **#1573**, **#1577** | 5b | hero |
| #1424 | MI8 | MI8 tower kit: LOD chain and baked windows for towers | #1385, **#1577** |  |  |
| #1315 | MI12 | MI12: Marinas and boats inside the zone | #1218, #1219 |  |  |
| #1450 | MI12 | MI12: Miami road graph: lanes, one-ways and turn connectors | #1220, #1221, #1227, #1339, **#1551**, #1569, #1571, #1575 |  | lanes |
| #1500 | MI12 | MI12: Junction control: signals and stop logic for Miami | #1229, #1450, #1576 |  | road |
| #1502 | MI12 | MI12: Parked cars on curbs, lots and garage decks | #1353, #1443, #1444, #1450 |  | road |
| #1503 | MI12 | MI12: Pedestrian sidewalk graph and crosswalks for Miami | #1342, #1450, #1500 |  | road |
| #1506 | MI12 | MI12: Boat navigation in Miami waters (channels, river, no-go flats) | #1226, #1229, #1450, **#1576** | 5c | road |
| #1512 | MI12 | MI12: Island marinas (Watson, Fisher, Venetian docks, Rickenbacker) | #1335, #1336 |  |  |
| #1514 | MI12 | MI12: Real street names and Miami-scale zoom on the map and minimap | #1225, #1450, #1508 |  | road |
| #1515 | MI12 | MI12: Miami POIs and `?at=` places for every landmark, venue, dock and marina | #1225, #1332, #1334 |  |  |

### W4 · content II

| Ticket | Phase | Title | Blocked by (open; **new** in bold) | Codex | Audit notes |
| --- | --- | --- | --- | --- | --- |
| #1267 | MI7 | MI7: Kit facades, Ocean Drive to Collins block group | #1239 |  |  |
| #1268 | MI7 | MI7: Kit facades, Washington to Drexel block group | #1239 |  |  |
| #1269 | MI7 | MI7: Kit facades, West Avenue and bayside block group | #1239 |  |  |
| #1278 | MI7 | MI7: Low-tier perf positions for South Beach (gate: under 800k triangles, 270 draws) | #1267, #1268, #1269, #1277 |  |  |
| #1365 | MI7 | Fabric SB-A1: Ocean Drive to Collins Avenue, 5th to 11th Street | #1364 | 5a | base, grid |
| #1366 | MI7 | Fabric SB-A2: Ocean Drive to Collins Avenue, 11th Street to the Collins Canal | #1364 |  | base, grid |
| #1367 | MI7 | Fabric SB-B1: Collins to Washington Avenue, 5th to 11th Street | #1364 |  | base, grid |
| #1368 | MI7 | Fabric SB-B2: Collins to Washington Avenue, 11th to 15th Street | #1364 |  | base, grid |
| #1369 | MI7 | Fabric SB-B3: Collins to Washington Avenue, 15th Street to the canal | #1364 |  | base, grid |
| #1370 | MI7 | Fabric SB-C1: Washington to Meridian Avenue, 5th to 9th Street | #1364 |  | base, grid |
| #1371 | MI7 | Fabric SB-C3: Washington to Meridian Avenue, 11th to 13th Street | #1364 |  | base, grid |
| #1372 | MI7 | Fabric SB-C4: Washington to Meridian Avenue, 13th to 15th Street | #1364 |  | base, grid |
| #1373 | MI7 | Fabric SB-C5: Washington to Meridian Avenue, 15th Street to Lincoln Road | #1364 |  | base, grid |
| #1374 | MI7 | Fabric SB-C6: Washington to Meridian Avenue, Lincoln Road to Dade Boulevard | #1364 |  | base, grid |
| #1375 | MI7 | Fabric SB-D1: Meridian Avenue to Alton Road, 5th to 7th Street | #1364 |  | base, grid |
| #1376 | MI7 | Fabric SB-D2: Meridian Avenue to Alton Road, 7th to 9th Street | #1364 |  | base, grid |
| #1377 | MI7 | Fabric SB-D4: Meridian Avenue to Alton Road, 11th to 15th Street (Flamingo Park blocks) | #1364 |  | base, grid |
| #1378 | MI7 | Fabric SB-D5: Meridian Avenue to Alton Road, 15th Street to Lincoln Road | #1364 |  | base, grid |
| #1379 | MI7 | Fabric SB-D6: Meridian Avenue to Alton Road, Lincoln Road to Dade Boulevard | #1364 |  | base, grid |
| #1380 | MI7 | Fabric SB-E1: Alton Road to West Avenue and the bay, 5th to 11th Street | #1364 |  | base, grid |
| #1381 | MI7 | Fabric SB-E2: Alton Road to West Avenue and the bay, 11th to 15th Street | #1364 |  | base, grid |
| #1382 | MI7 | Fabric SB-E3: Alton Road to West Avenue and the bay, 15th Street to Dade Boulevard | #1364 |  | base, grid |
| #1383 | MI7 | Fabric SP-1: South Pointe east of Washington Avenue (towers, Ocean Drive south of 5th) | #1364 |  | base, grid |
| #1384 | MI7 | Fabric SP-2: South Pointe west of Washington Avenue (Alton Road south of 5th, marina side) | #1364 |  | base, grid |
| #1287 | MI9 | MI9: Construction kit and tower crane model | #1286 |  |  |
| #1288 | MI9 | MI9: Waldorf Astoria (parody must differ from Wallsdorf Towers) | #1286 | 5b | hero |
| #1289 | MI9 | MI9: Cipriani (parody TBD) | #1286 | 5b | hero |
| #1290 | MI9 | MI9: Baccarat (parody TBD) | #1286 | 5b | hero |
| #1291 | MI9 | MI9: Okan Tower (parody TBD) | #1286, #1287 | 5b | hero |
| #1292 | MI9 | MI9: 1428 Brickell (parody TBD) | #1286, #1287 | 5b | hero |
| #1293 | MI9 | MI9: Mercedes-Benz Places (parody TBD) | #1286, #1287 | 5b | hero |
| #1294 | MI9 | MI9: crane-sites view and `?at=crane-sites` | #1291, #1292, #1293 |  |  |
| #1452 | MI9 | MI9: Brickell towers under construction in 2026: Santander Tower and LOFTY Brickell | #1286, #1287 | 5b | hero |
| #1453 | MI9 | MI9: Park West sites under construction: Downtown 6th, E11EVEN Beyond and Legacy | #1286, #1287 | 5b | hero |
| #1454 | MI9 | MI9: Tower crane model (source CC0/CC BY first) | #1286 | 5b |  |
| #1455 | MI9 | MI9: Construction kit (slab edges, columns, formwork, netting, hoist, work lights) | #1286, #1385 | 5b |  |
| #1295 | MI10 | MI10: Remaining towers over 150 m (generic type plus overrides) | #1286 |  |  |
| #1296 | MI10 | MI10: Brickell Avenue block group fabric | #1286 |  |  |
| #1297 | MI10 | MI10: Downtown core block group fabric | #1286 |  |  |
| #1298 | MI10 | MI10: Riverwalk, river quays and Brickell Key | #1286 |  |  |
| #1299 | MI10 | MI10: Bayfront Park and the Freedom Tower | #1286 |  |  |
| #1637 | MI10 | MI10: Crypto Bear statue (parody of the Miami Bull) at the Wolfson Campus | #1226, #1333, #1571, #1297 |  | base |
| #1300 | MI10 | MI10: Metromover and Metrorail guideways and stations (static) | #1286 |  |  |
| #1301 | MI10 | MI10: Low-tier perf positions at Brickell streets | #1295, #1296, #1297, #1298 |  |  |
| #1302 | MI10 | MI10: Venetian Islands and causeway (blocked on research data) | #1216 |  |  |
| #1303 | MI10 | MI10: Fisher Island (blocked on research data) | #1216 |  |  |
| #1304 | MI10 | MI10: Star, Palm and Hibiscus Islands (blocked on research data) | #1216 |  |  |
| #1305 | MI10 | MI10: Virginia Key (and Key Biscayne if in reach) (blocked on research data) | #1216 |  |  |
| #1386 | MI10 | Fabric BR-1: Brickell core, Miami River to SW 8th Street (Brickell City Centre blocks) | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1387 | MI10 | Fabric BR-2: Brickell Avenue, SW 8th to SW 13th Street | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1388 | MI10 | Fabric BR-3: South Miami Avenue to SW 2nd Avenue, SW 8th to 13th Street | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1389 | MI10 | Fabric BR-4: Brickell, SW 13th Street to SE 15th Road | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1390 | MI10 | Fabric BR-5: Brickell Bay towers, SE 15th Road to SE 25th Road | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1391 | MI10 | Fabric BR-6: Brickell Avenue to South Miami Avenue, 15th Road to 25th Road | #1364 |  | base, grid |
| #1392 | MI10 | Fabric BR-7a: South Miami Avenue to SW 2nd Avenue, 15th Road to 25th Road (north half) | #1364 |  | base, grid |
| #1393 | MI10 | Fabric BR-7b: South Miami Avenue to SW 2nd Avenue, 15th Road to 25th Road (south half) | #1364 |  | base, grid |
| #1394 | MI10 | Fabric BR-8: West of SW 2nd Avenue, SW 15th Road to 25th Road | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1395 | MI10 | Fabric BR-9: South Brickell, south of SE 25th Road | #1279, #1364, #1385 |  | base, grid |
| #1396 | MI10 | Fabric BR-W1: West Brickell and Riverside, north of the river, west half | #1364 |  | base, grid |
| #1397 | MI10 | Fabric BR-W2: West Brickell, river to SW 8th Street, west half | #1364 |  | base, grid |
| #1398 | MI10 | Fabric BR-W3: West Brickell and Riverside, north of the river, east half | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1399 | MI10 | Fabric BR-W4: West Brickell, river to SW 8th Street, east half (river towers) | #1364 |  | base, grid |
| #1400 | MI10 | Fabric BR-W5: West Brickell, SW 8th to 13th Street, west third | #1364 |  | base, grid |
| #1401 | MI10 | Fabric BR-W6: West Brickell, SW 8th to 13th Street, middle third | #1364 |  | base, grid |
| #1402 | MI10 | Fabric BR-W7: West Brickell, SW 8th to 13th Street, east third (I-95 edge) | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1403 | MI10 | Fabric BR-W8: West Brickell, SW 13th Street to 15th Road, west half | #1364 |  | base, grid |
| #1404 | MI10 | Fabric BR-W9: West Brickell, SW 13th Street to 15th Road, east half | #1364 |  | base, grid |
| #1405 | MI10 | Fabric DT-1: Biscayne Boulevard bayfront, river to NE 8th Street | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1406 | MI10 | Fabric DT-2: Downtown core, Flagler Street to the river | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1407 | MI10 | Fabric DT-3a: NE 2nd Avenue to NW 2nd Avenue, Flagler to NE 5th Street (Government Center) | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1408 | MI10 | Fabric DT-3b: NE 2nd Avenue to NW 2nd Avenue, NE 5th to 8th Street (Worldcenter) | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1409 | MI10 | Fabric DT-4a: Overtown south, west of NW 2nd Avenue to I-95 | #1364 |  | base, grid |
| #1410 | MI10 | Fabric DT-4b: Overtown south, west of I-95 | #1364 |  | base, grid |
| #1411 | MI10 | Fabric DT-5: Park West and Museum Park, NE 8th to NE 14th Street | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1412 | MI10 | Fabric DT-6: Overtown north, NW 8th to NW 14th Street | #1364 |  | base, grid |
| #1413 | MI10 | Fabric DT-7: Edgewater bayfront north of NE 14th Street | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1414 | MI10 | Fabric DT-8: Omni, NE 2nd Avenue to NW 2nd Avenue north of NE 14th Street | #1364, #1385, #1422, #1423, #1424 |  | base, grid |
| #1415 | MI10 | Fabric DT-9: West of NW 2nd Avenue north of NW 14th Street | #1364 |  | base, grid |
| #1456 | MI10 | MI10 towers: Museum Park and Park West bayfront (7 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1457 | MI10 | MI10 towers: Worldcenter (7 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1458 | MI10 | MI10 towers: Biscayne bayfront, Flagler to the river (6 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1459 | MI10 | MI10 towers: Downtown core and Government Center (3 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1460 | MI10 | MI10 towers: the river towers (4 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1461 | MI10 | MI10 towers: Brickell north (SW 8th to 10th Street) (5 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1462 | MI10 | MI10 towers: Brickell Avenue mid (SW 10th to 13th Street) (5 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1463 | MI10 | MI10 towers: Brickell south (8 towers) | #1286, #1332, #1385, #1423 | 5b | base, hero |
| #1464 | MI10 | MI10: Stephen P. Clark Center and Government Center | #1286, #1332, #1385 | 5b | base, hero |
| #1465 | MI10 | MI10: Riverwalk north bank and quays (Downtown) | #1226, #1341, **#1571**, **#1572** | 5c | grid |
| #1466 | MI10 | MI10: Riverwalk south bank, river mouth and the Miami Circle | #1226, #1341, **#1571**, **#1572** | 5c | grid |
| #1467 | MI10 | MI10: Brickell Key (island ground, loop road, promenade and towers) | #1286, #1335, #1385, **#1571**, **#1572** | 5c | base, grid |
| #1468 | MI10 | MI10: Bayfront Park (amphitheatre, fountain, Torch of Friendship, lawns) | #1226, #1341, **#1571**, **#1572** | 5c | grid |
| #1469 | MI10 | MI10: Freedom Tower | #1239, #1332, **#1571**, **#1573**, **#1577** | 5b | hero |
| #1470 | MI10 | MI10: Guideway and station kit for Metrorail and Metromover | #1286, **#1572** |  | grid |
| #1471 | MI10 | MI10: Metrorail guideway, Government Center and Brickell stations | #1470 | 5b | base, grid |
| #1472 | MI10 | MI10: Metromover Brickell loop and stations | #1470 | 5b | base, grid |
| #1473 | MI10 | MI10: Metromover inner and Omni loops and stations | #1470 | 5b | base, grid |
| #1474 | MI10 | MI10: Kaseya Center arena and plaza (parody name) (blocked on research data) | #1286, #1346 | 5a | base, hero |
| #1475 | MI10 | MI10: Pérez Art Museum, Frost Science and Museum Park (blocked on research data) | #1286, #1346 | 5a (hard) | base, hero |
| #1476 | MI10 | MI10: Bayside Marketplace and its marina (parody name) (blocked on research data) | #1286, #1346 | 5a | base, hero |
| #1477 | MI10 | MI10: Flagler Street historic core (old Courthouse, Olympia Theater, duPont Building) (blocked on research data) | #1286, #1346 | 5a | base, hero |
| #1478 | MI10 | MI10: Adrienne Arsht Center (blocked on research data) | #1286, #1346 | 5a | base, hero |
| #1479 | MI10 | MI10: Aerial worst case gate (helicopter over Brickell, Downtown and South Beach) | #1357, #1424 |  | range |
| #1480 | MI10 | MI10: Low-tier perf positions for Downtown streets | #1405, #1406 |  |  |
| #1481 | MI10 | MI10: Perf positions for the islands and crossings | #1227, **#1570** |  |  |
| #1482 | MI10 | MI10: Venetian Islands, Biscayne Island and San Marco Island | #1335, #1336, #1337, #1338, #1341, #1348, #1352, **#1571**, **#1572** |  | base, grid |
| #1483 | MI10 | MI10: Venetian Islands, San Marino Island and Di Lido Island | #1335, #1336, #1337, #1338, #1341, #1348, #1352, **#1571**, **#1572** |  | base, grid |
| #1484 | MI10 | MI10: Venetian Islands, Rivo Alto Island and Belle Isle | #1335, #1336, #1337, #1338, #1341, #1348, #1352, #1385, **#1571**, **#1572** |  | base, grid |
| #1485 | MI10 | MI10: Venetian Causeway full length (12 spans, two drawbridges, toll plaza) | #1229, #1231, #1232, #1338, #1339, #1482, #1483, #1484, **#1570** | 5c | grid |
| #1486 | MI10 | MI10: Star Island and Monument Island (Flagler Memorial) | #1227, #1335, #1336, #1337, #1338, #1339, #1341, #1348, #1352, **#1571**, **#1572** | 5c | base, grid |
| #1487 | MI10 | MI10: Palm Island | #1227, #1335, #1336, #1337, #1338, #1339, #1341, #1348, #1352, **#1571**, **#1572** | 5c | base, grid |
| #1488 | MI10 | MI10: Hibiscus Island | #1335, #1336, #1337, #1338, #1339, #1341, #1348, #1352, #1487, **#1571**, **#1572** |  | base, grid |
| #1489 | MI10 | MI10: Fisher Island ground, golf course, beach and roads | #1335, #1336, #1337, #1338, #1341, **#1571**, **#1572** | 5c | grid |
| #1490 | MI10 | MI10: Fisher Island buildings and the Vanderbilt Mansion | #1348, #1351, #1352, #1489 |  | base, grid |
| #1491 | MI10 | MI10: Fisher Island marinas, ferry landing and Terminal Island | #1227, #1336, #1337, #1338, #1339, #1341, #1489 | 5c | grid |
| #1492 | MI10 | MI10: Virginia Key ground, beaches and the Rickenbacker Causeway inside the area | #1231, #1232, #1335, #1336, #1337, #1338, #1339, #1341, **#1572** |  | base, grid |
| #1493 | MI10 | MI10: Miami Marine Stadium, the former Seaquarium and Rickenbacker Marina | #1341, #1492 |  | grid |
| #1494 | MI10 | MI10: Watson Island detail (Jungle Island, Children's Museum, marina) | #1224, #1227, #1335, #1336, #1338, #1341, **#1571**, **#1572** | 5c | base, grid |
| #1557 | MI10 | MI10: MiamiCentral station and the Brightline/Tri-Rail approach (static) | #1286, #1470 |  | base, grid |
| #1314 | MI12 | MI12: Traffic, pedestrians, police and parked cars in Miami | #1220, #1221 |  |  |
| #1501 | MI12 | MI12: Traffic in the Miami zone (spawn, despawn, causeways) | #1450, #1500, #1572, #1575, #1576 |  | road |
| #1504 | MI12 | MI12: Pedestrians in Miami (island rule: within 450 m of a player) | #1342, #1503, #1576 |  | road |
| #1505 | MI12 | MI12: Police in Miami (patrols, stations, boats) | #1501, #1503, #1506, #1576 |  | road |
| #1507 | MI12 | MI12: Server memory and tick with the whole Miami zone awake (two rooms, 512 MB) | #1222, #1223, #1501, #1503, #1504, #1505, #1506, #1572 |  | p5 |
| #1559 | MI12 | MI12: Miami zone end-to-end test with two real clients | #1227, #1311, #1501, #1504, **#1578** |  | road, range, spawn |

### W5 · late

| Ticket | Phase | Title | Blocked by (open; **new** in bold) | Codex | Audit notes |
| --- | --- | --- | --- | --- | --- |
| #1306 | MI11 | MI11: Miami skyline proxy seen from the main map | #1201, #1202, #1424, **#1577**, **#1578** | 5b | base |
| #1307 | MI11 | MI11: Backdrop lands (Mid-Beach, Little Havana, Edgewater) and the Westshore seam | #1296 |  |  |
| #1308 | MI11 | MI11: the main map's skyline seen from Miami; night skyline | #1306 | 5b | range |
| #1309 | MI11 | MI11: PortMiami, cranes and cruise ships (blocked on research data) | #1216 |  |  |
| #1310 | MI11 | MI11: Fisher, Virginia Key and backdrop island horizon (blocked on research data) | #1216, #1303, #1305, #1335, #1492 |  | range |
| #1416 | MI11 | MI11 backdrop fabric OUT-1: north mainland beyond Downtown (Edgewater, Wynwood edge, Overtown west) | #1286, #1357, #1424 |  | base, grid |
| #1417 | MI11 | MI11 backdrop fabric OUT-2: Little Havana and the river west of I-95, north part | #1286, #1357 |  | base, grid |
| #1418 | MI11 | MI11 backdrop fabric OUT-3: Little Havana and Shenandoah, south of SW 8th Street | #1286, #1357 |  | base, grid |
| #1419 | MI11 | MI11 backdrop fabric OUT-4: The Roads and south-west Brickell edge | #1286, #1357 |  | base, grid |
| #1420 | MI11 | MI11 backdrop fabric OUT-5: leftover Miami Beach and causeway-side footprints outside the detail districts | #1286, #1357 |  | base, grid |
| #1421 | MI11 | MI11: Westshore seam, farLandEdge exemption and the mainland walls | #1416, #1417, #1418, #1419 |  | grid |
| #1495 | MI11 | MI11: PortMiami ground, wharves, roads and the tunnel portals | #1232, #1335, #1336, #1337, #1338, #1339, #1341, **#1572** | 5c | base, grid |
| #1496 | MI11 | MI11: PortMiami cruise terminals AA, A, B and C | #1495 |  | grid |
| #1497 | MI11 | MI11: PortMiami cruise terminals D/E/F, G (under construction) and V | #1455, #1495 | 5c | grid |
| #1498 | MI11 | MI11: PortMiami container yard and gantry cranes | #1495 | 5c | grid |
| #1499 | MI11 | MI11: Moored cruise ships and Government Cut traffic | #1495, #1496, #1497 | 5c | grid |
| #1316 | MI13 | MI13 enterable club: Mangle's Tropical Cafe (900 Ocean Dr) | #1239, #1247, #1314, #1518 | 5a | base |
| #1317 | MI13 | MI13 enterable club: M3 (in the old theatre) (1235 Washington Ave) | #1239, #1314, #1518, #1552, #1554 | 5a | base |
| #1318 | MI13 | MI13 enterable club: Twirl (1057 Washington Ave) | #1239, #1314, #1518, #1552, #1554 | 5a | base |
| #1319 | MI13 | MI13 enterable club: Kill Your Idle (222 Espanola Way) | #1239, #1274, #1314, #1518, #1554 | 5a | base |
| #1320 | MI13 | MI13: The Brooklyner pool deck party | #1235, #1314 |  | base |
| #1321 | MI13 | MI13: Instanced crowd tier and anchored crowds | #1314 |  |  |
| #1322 | MI13 | MI13: Drunk pedestrians | #1314, #1518 |  |  |
| #1323 | MI13 | MI13: Brickell/Downtown nightlife fronts and rooftop bars (blocked on research data) | #1215, #1295 |  |  |
| #1518 | MI13 | MI13: Anchored crowds per venue (queues, terraces, dance floors) | #1334, #1504, #1517 |  |  |
| #1519 | MI13 | MI13: Ocean Drive and Washington night street crowds | #1322, #1504, #1517, #1518 |  | road |
| #1520 | MI13 | MI13: Park West superclub (E11EVEN, parody name) | #1334, #1518, #1554 |  | base |
| #1521 | MI13 | MI13: Club Space, Floyd and The Ground (34 NE 11th St, parody names) | #1334, #1518, #1554 |  | base |
| #1522 | MI13 | MI13: Downtown bars (Giselle rooftop, The Corner, Mama Tried, Jolene, MODE) | #1334, #1518, #1523 |  | base |
| #1523 | MI13 | MI13: Tower lobbies and the express lift to rooftop venues | #1286, #1422 |  |  |
| #1524 | MI13 | MI13: Brickell rooftops (Sugar and Tea Room at the 40th-floor hotel, Rosa Sky, Better Days) | #1284, #1334, #1518, #1523 |  | base |
| #1525 | MI13 | MI13: Waterfront venues (Area 31 terrace, Kiki on the River) | #1334, #1465, #1518, #1523 |  |  |
| #1526 | MI13 | MI13: Washington Avenue rooftop bars (Moxy's two roofs, the Esmé roof) | #1334, #1518, #1523 |  | base |
| #1527 | MI13 | MI13: Small South Beach bars (Lost Weekend, Do Not Sit On The Furniture, Swizzle) | #1239, #1274, #1334, #1518 |  |  |
| #1528 | MI13 | MI13: Collins Avenue hotel lobbies enterable (Delano, National, Raleigh, Sagamore, Shelborne and the south Collins heroes) | #1257, #1258, #1259, #1260, #1261, #1262, #1263, #1264, #1358, #1427, #1428, **#1571**, **#1573**, **#1577** |  | hero |
| #1529 | MI13 | MI13: Hotel bars on Collins (Delano lobby bar, the Shelborne's downstairs lounge) | #1263, #1334, #1427, #1518, #1528 |  |  |
| #1530 | MI13 | MI13: Ocean Drive hero hotel ground floors enterable (lobbies, bars, terraces) | #1239, #1266, #1358, #1425, #1426, **#1571**, **#1573**, **#1577** |  | hero |
| #1531 | MI13 | MI13: Night music bleed from venues | #1334, #1516 |  |  |
| #1554 | MI13 | MI13: Club door: queue, bouncer, pay to skip, thrown out for fighting | #1518 |  |  |
| #1555 | MI13 | MI13: Café seating on Ocean Drive (sit and order) and hostess barks | #1244, #1449, #1518 | 5a |  |
| #1556 | MI13 | MI13: Palais drag street show | #1250, #1265, #1314, #1518 |  |  |
| #1324 | MI14 | MI14: Beach life (volleyball, muscle beach, sunbathers, banner plane) | #1277, #1321 |  |  |
| #1325 | MI14 | MI14: Switch on destructible heroes (needs MI2) | #1194, #1266, **#1574** |  | ds |
| #1326 | MI14 | MI14: Every Miami perf position in the perf check | #1278, #1301, #1317, #1479, #1480, #1481, #1533 |  |  |
| #1327 | MI14 | MI14: Realism pass hunting ugliness | #1324, #1325, #1326 |  |  |
| #1532 | MI14 | MI14: Sunbathers, umbrellas and lounger concessions on the South Beach sand | #1446, #1517, #1518 |  |  |
| #1533 | MI14 | MI14: Beach volleyball and Muscle Beach at Lummus Park | #1446, #1518 |  |  |
| #1534 | MI14 | MI14: Banner plane, offshore jet skis and boats | #1333, #1446 |  |  |
| #1535 | MI14 | MI14: Destruction on for the Ocean Drive hotels | #1194, #1266, #1530, #1539, **#1574** |  | ds |
| #1536 | MI14 | MI14: Destruction on for the Collins Avenue hotels | #1194, #1266, #1528, #1535, #1539, **#1574** |  | ds |
| #1537 | MI14 | MI14: Destruction on for Washington Avenue heroes and the clubs | #1194, #1316, #1317, #1318, #1319, #1535, #1539, #1552, **#1574** |  | ds |
| #1538 | MI14 | MI14: Rubble routing and rebuild timing in Miami | #1501, #1504, #1505, #1535 |  | road |
| #1539 | MI14 | MI14: Lazy tables for fire cells, window holes, venue props and signs (MI2 follow-up) | #1194, **#1574** |  | ds |
| #1540 | MI14 | MI14: Specific Miami sound sources (Metromover, drawbridge bells, ship horns, cranes, banner plane) | #1229, #1294, #1472, #1485, #1499, #1516, #1534 |  |  |
| #1541 | MI14 | MI14: Phone and Low tier pass in Miami (iPhone) | #1326 |  |  |
| #1542 | MI14 | MI14 realism pass: Ocean Drive and Lummus Park | #1266, #1446, #1532, #1533, #1534, #1535 |  | base |
| #1543 | MI14 | MI14 realism pass: Collins to Washington Avenue | #1267, #1268, #1536, #1537 |  | base |
| #1544 | MI14 | MI14 realism pass: west South Beach and South Pointe | #1269, #1383, #1384 |  | base |
| #1545 | MI14 | MI14 realism pass: Brickell | #1295, #1296 |  | base |
| #1546 | MI14 | MI14 realism pass: Downtown | #1297 |  | base |
| #1547 | MI14 | MI14 realism pass: the islands and causeways | #1227, #1302, #1303, #1304, #1305 |  | base |
| #1548 | MI14 | MI14 realism pass: every district at night | #1542, #1543, #1544, #1545, #1546, #1547, #1549 | 5b | base |
| #1549 | MI14 | MI14 realism pass: PortMiami and the horizon | #1306, #1309 |  | base |
