# Real Miami: the north extension (MI15)

A later phase of the real-Miami area (spec [docs/MIAMI-ISLAND.md](../MIAMI-ISLAND.md), epic #1207, phase issue #1583). It extends the 1:1 Miami Beach data and the playable area north from today's data edge to the Collins Canal. Written 2026-12-11. The binding technical rules are in [ARCHITECTURE.md](ARCHITECTURE.md); the build order is wave W6 in [ROADMAP.md](ROADMAP.md).

## 1. Why, and when

On 2026-12-11 the owner left the Miami Beach Convention Center, the Holocaust Memorial and the Botanical Garden out of the current build, because they lie north of the data edge, and asked for a separate phase to extend the data north. **The owner wants the south part finished first.** So MI15 starts after MI14 (#1206), or earlier if the owner says so. The checkpoint #1584 (owner go) blocks every MI15 ticket.

## 2. Where the edge is today, and the real geography

- Today's data is clipped at **world z 1900**, the north wall of `MIAMI_SEA` (z grows southward, so "north of z 1900" means z < 1900). On Collins Avenue that is just north of the Shelborne (1801 Collins); on Washington Avenue it is about 18th Street.
- The spec (§3) assumed the Collins Canal ran about 300 m north of 17th Street and ended Miami Beach there in "a natural inlet" near z 1850. **That is wrong.** An Overture pull on 2026-12-11 shows the canal runs diagonally along Dade Boulevard, from Biscayne Bay at about world (3190, 2270) north-east to Lake Pancoast at about (4925, 1240). It crosses z 1900 near x 3740.
- So the current edge cuts straight through the Convention Center (which runs from about z 2040 north to z 1550), Pride Park and the Shore Club, and may leave a wedge of land north of the canal west of x 3740.
- North of the canal is Mid-Beach (the golf course, the Sunset Islands); east of Lake Pancoast, Collins Avenue and the beach carry on north without a break.

| Place | World (x, z), approximate | Source |
| --- | --- | --- |
| Miami Beach Convention Center | centroid (4325, 1790), about 86,700 m², 27.4 m | Overture building |
| Holocaust Memorial | (4055, 1796) | Overture place |
| Miami Beach Botanical Garden | x 4064..4166, z 1698..1849 | Overture land use |
| Pride Park | x 4020..4172, z 1876..2026 | Overture land use |
| Collins Park (Bass Museum) | x 4613..4952, z 1520..1725 | Overture land use |
| The Setai tower | (4857, 1788), about 117 m | Overture building |
| Shore Club | (4823, 1860) | Overture place |
| W South Beach | (4932, 1561), about 70 m | Overture building |
| 1 Hotel South Beach | (4950, 1370) | Overture place |
| Collins Canal | bay mouth (3190, 2270) to Lake Pancoast (4925, 1240) | Overture water |

These are from a throwaway pull; #1586 rebuilds them properly with provenance.

## 3. Scope

**In:** the land south and east of the Collins Canal from z 1900 north to the canal, and the barrier strip east of Lake Pancoast to about 24th Street, just north of the 1 Hotel. About **119 footprints** (99 with a height in Overture). Landmarks:

| Landmark | Name in game | Ticket |
| --- | --- | --- |
| Miami Beach Convention Center | real (public) | #1432 (moved from MI7) |
| Holocaust Memorial | real (public), respect rules | #1592 (split from #1434) |
| Miami Beach Botanical Garden | real (public) | #1593 (split from #1434) |
| Bass Museum of Art and Collins Park | real (public) | #1594 |
| Miami Beach Regional Library and Miami City Ballet | real (public) | #1595 |
| The Setai | parody | #1596 |
| Shore Club | parody | #1597 |
| W South Beach | parody | #1598 |
| 1 Hotel South Beach | parody | #1599 |

Miami Beach City Hall (17th Street) is south of z 1900 and stays in MI7 on #1434.

**Out:** Mid-Beach and anything north of the canal, the Julia Tuttle Causeway (owner question 3 keeps its default: alignment recorded only), and the bridges over the canal (they lead to Mid-Beach; their south approaches end in turnarounds).

**The new edge:**
- **West and centre:** the Collins Canal is the shore, with a seawall along Dade Boulevard. Its water joins the channel sea.
- **East:** from Lake Pancoast to the ocean, Miami Beach ends in an inlet just north of the 1 Hotel. This is invented (in the real city the land carries on), and it goes in `approximations.md`.
- **Footprints are never clipped**, at the new edge or at z 1900: a building is in or out whole, by its owner point.

## 4. Data needs

| Need | Source | Ticket |
| --- | --- | --- |
| Footprints, streets, land use, water, places | Overture (OSM-sourced, ODbL), the MI0 pipeline with a wider clip | #1586 |
| Roof heights | NOAA 2021 LiDAR COPC: add the tiles that cover the extension to `lidar-tiles.json` | #1586 |
| Shoreline | CUSP, plus Overture water for the canal and Lake Pancoast | #1586 |
| Lane counts | OSM tags from Geofabrik's Florida extract (see below) | #1586, #1450 |
| Facades, photos, the memorial's layout, the canal's crests and bridges, beach profile, lifeguard colours | **Codex brief "handoff-north"** | #1587 |

**Codex brief:** in the project files at `miami-island/codex-handoff-north/brief.md`. Codex works on branch `codex/miami-specs-north` in `docs/miami-recreation/handoff-north/`, additions only, then writes REPORT.md. #1587 ingests it. Where handoff 5a already covers the Convention Center, the memorial and the garden, the north brief only fills the gaps. The owner may hand the brief to Codex before #1584 closes, since research changes nothing in the game.

**Lane counts:** the owner allowed `download.geofabrik.de` in the cloud environment on 2026-12-11, so #1450 (and #1586 for the new streets) reads the OSM lane tags from `florida-latest.osm.pbf`. A first check from a cloud thread that day still got connection resets from the host. If that persists, run that one download on the owner's computer through the device folder tools, or give the extraction to Codex.

## 5. Effect on the frame, the sea and the grid

- **`MIAMI_SEA` and `MIAMI_CHANNEL` do not change.** The new land (about x 3100..5300, z 1230..1900) sits inside `MIAMI_CHANNEL` (x 600..5360, z 520..1900), which is already sea, so `SEA_BOUNDS`, `seaWalls()` and the airspace stay the same. The channel stays open water west of x ~3100, so boats still pass.
- **A new rectangle, `MIAMI_NORTH`** (x 3100..5360, z 1100..1900), joins `MIAMI_SEA` in a union `MIAMI_EXTENT`. The data clip, the respawn region, the map tiles' coverage and every "is this Miami" check read the union (#1585). Moving the whole north wall of `MIAMI_SEA` instead was rejected: west of the channel it would run into the Westshore backdrop (which ends at z 1780), and the rule is that no far region touches the Miami sea.
- **The gap to Isla Larga** shrinks from about 1.7 km to about 1.1 km (Isla Larga's south tip is at z 154). It stays open water with no road link.
- **The zone wakes from further away.** `MIAMI_ZONE_REACH` (1500 m, measured to Miami land) would now reach Isla Larga's south end. #1585 measures the idle and awake cost from Isla Larga town; per-tile residency (#1572) should keep the far tiles asleep, and if it doesn't, the reach shrinks for the north district only.
- **The grid (#1569)** needs no change: cells and tiles are world `floor(x/64)`. A new district, `collins-park`, with its own slot and lazy chunk, holds the whole tiles that lie north of z 1792 (tile rows 4 to 6). The tile row that straddles z 1900 (z 1792..2047) stays in `south-beach`, so a district stays a set of whole tiles.
- **Data hash and range:** the data hash (#1578) bumps; `MIAMI_RANGE` must still reach the new tiles.

## 6. Tickets (#1583 to #1604, plus #1432)

| Ticket | What | Blocked by |
| --- | --- | --- |
| #1583 | Phase issue MI15 | #1584 |
| #1584 | Owner go (checkpoint, after the south part) | #1206 (MI14) |
| #1585 | Frame, bounds and zone reach | #1584, #1569, #1572, #1578 |
| #1586 | Data: footprints, streets, land use, LiDAR heights, lane tags | #1584, #1585, #1551, #1450 |
| #1587 | Data gap: Codex "handoff-north" research and ingest | #1584 |
| #1588 | Land, canal shore, beach and the inlet | #1585, #1586, #1587, #1571, #1341, #1344 |
| #1589 | Streets and sidewalks | #1586, #1588 |
| #1590 | Blockout, district and map | #1588, #1589, #1361, #1577 |
| #1591 | Owner review N: scale and placement (checkpoint) | #1590 |
| #1432 | Convention Center (moved) | #1591, #1587, plus its own |
| #1592 to #1599 | The eight other landmarks, one agent each | #1591, #1587, #1573, #1571, #1574 |
| #1600, #1601 | Fabric tiles N-W and N-E | #1591, #1348, #1360, #1364 |
| #1602 | Streetscape and public realm (reuse) | #1591, #1587, #1443, #1444, #1447, #1220 |
| #1603 | City systems: road graph, traffic, people, police, map, respawn | #1589, #1450, #1501, #1503, #1505, #1514, #1312, #1534 |
| #1604 | Perf positions, budgets, realism pass, owner sign-off | all of the above, #1479, #1480 |

Order: #1584 → #1585 and #1587 → #1586 → #1588 → #1589 → #1590 → review #1591 → landmarks, fabric and streetscape in parallel (three or four agents at a time) → #1603 → #1604.

Every ticket follows the ticket standard (Goal, Scope, Inputs, Requirements covered, Acceptance criteria, Visual checks, Performance limits, Network and protocol, Dependencies, Definition of done, rules block). Requirements NORTH-1 to NORTH-19 are in the requirements matrix.

**Reuse rule:** lifeguard stations are the one existing stand recoloured per station; palms, lamps, benches, canopies and garden plants are existing models varied by scale, tint and rotation. Hand-built models only for the landmarks above.

## 7. What changes in the south tickets

Nothing, until MI15 starts. South tickets that stop at "the data edge (z 1900)" stay as written: #1443 and #1444 (Collins and Washington Avenues), #1427 (the Shelborne), #1513 (map tiles), #1534 (banner plane), #1312 (respawn), #1421 (horizon strip), #1344 (bathymetry). MI15's #1602 and #1603 extend their rules north afterwards. The spec's §3 line about the inlet "300 m north of 17th Street" is corrected in place.

## 8. Question for the owner

**How far north?** Default (built unless you say otherwise): to the Collins Canal, with the canal as the shore, and on the beach strip to just north of the 1 Hotel (about 24th Street), ending in an invented inlet. Alternatives: (a) stop at Dade Boulevard on the west side but keep a thin strip of land on the canal's north bank, so the canal reads as a canal rather than a shoreline; or (b) go further north into Mid-Beach, which narrows the sea gap to Isla Larga further. The answer is recorded on #1584.
