# Real Miami: the north extension (MI15)

Two halves, both after the south part: **part A**, Miami Beach to the Collins Canal (MI15a, #1583), and **part B**, the mainland to Wynwood (MI15b, #1606, added later the same day when the owner asked for Miami to reach at least Wynwood).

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

## 8. Questions for the owner (part A)

**How far north?** Default (built unless you say otherwise): to the Collins Canal, with the canal as the shore, and on the beach strip to just north of the 1 Hotel (about 24th Street), ending in an invented inlet. Alternatives: (a) stop at Dade Boulevard on the west side but keep a thin strip of land on the canal's north bank, so the canal reads as a canal rather than a shoreline; or (b) go further north into Mid-Beach, which narrows the sea gap to Isla Larga further. The answer is recorded on #1584.

---

# Part B: the mainland to Wynwood (MI15b)

## B1. What and why

On 2026-12-11 the owner asked for Miami to extend "at least up to Wynwood". That is the mainland north of Downtown: Edgewater on the bay, the north end of the Arts & Entertainment District, Midtown and Wynwood. Like part A it waits for the south part and the owner's go (#1584). Phase issue #1606.

## B2. Where it lands

| Place | World (x, z), approximate |
| --- | --- |
| Today's data edge (MIAMI_SEA north wall) | z 1900 (about NE 17th Street) |
| Margaret Pace Park (already in the data) | (-926, 2075) |
| NW 20th St & N Miami Ave | (-1890, 1777) |
| Wynwood Walls | (-2318, 1190) |
| Margulies Collection | (-2837, 1102) |
| Paramount Bay (about 168 m) | (-1111, 1688) |
| Edgewater bay shore at NE 30th St | (-892, 996) |
| The Shops at Midtown Miami | (-1768, 403) |
| NE 36th St & Biscayne Blvd | (-1247, 278) |
| NW 36th St & I-95 | (-3102, 289) |
| Rubell Museum (out: west of x -3600) | (-3774, 1498) |
| Mainland spawn | (0, 0) |

**Scope:** from z 1900 north to NE/NW 36th Street (z about 200), from the bay shore west to the Miami sea's west wall (x -3600, about 450 m past I-95). About **2,350 footprints** in a 2026-12-11 Overture pull: Edgewater about 390, the Biscayne corridor and Midtown about 390, Wynwood about 990, west of I-95 about 580 (far shell only). **Out:** the Design District (NE 38th to 41st, an option for the owner), the Rubell Museum, and I-95, I-195 and the Julia Tuttle Causeway (solid scenery at the edge; owner question 3 keeps its default).

## B3. What it collides with (the hard part)

The real mainland north of Downtown falls on ground the game already uses:
1. **The Westshore backdrop** (`regions.ts`, a far region from x -4086 to -636 and z -2000 to 1780 after `moveIn`) covers Wynwood and most of Edgewater. Far regions have no colliders and must never sit inside Miami. **Fix (#1607):** trim the Westshore so its south coast runs at about z 200, and exempt the seam with Miami's west wall from `farLandEdge`. Its north part, the skyline seen from `?at=skyline`, stays.
2. **Four backdrop keys** (Coral Key, the backdrop Star Island, Pelican Key and Heron Key, x -621..446, z 590..1130) sit in what is really open Biscayne Bay east of Edgewater. **Default: remove them** (#1607), with before and after views. They are scenery only.
3. **The bay's south wall** at z 520 (x -536..600) would cut the real bay. **Fix (#1607):** a new sea rectangle `MIAMI_BAY_NORTH` (x -950..600, z 200..1900) joins `SEA_BOUNDS`; the general `seaWalls()` drops that wall segment, so today's bay opens into Miami's north bay. The bed eases from the 2 to 3 m flats into today's bay bed with no step.
4. **The spawn is close.** NE 36th Street at Biscayne Boulevard is about **1,280 m from the mainland spawn**, inside `MIAMI_ZONE_REACH` (1500 m) and `MIAMI_RANGE` (1800 m, `frame.ts`). Unchecked, every player at spawn would wake the server zone and load Miami's client chunk. **#1608 settles this before any content:** the mainland-north districts load per tile by distance (#1361, #1572), the spawn view draws only a far proxy that replaces what the Westshore drew there, and the spawn's Low budget and Medium first download stay unchanged.

## B4. Frame, sea and grid

- `MIAMI_MAINLAND_NORTH` (extent, x -3600..600, z 200..1900) joins `MIAMI_EXTENT` from part A. `MIAMI_BAY_NORTH` (sea) as above. `MIAMI_SEA` and `MIAMI_CHANNEL` themselves stay as they are.
- Two new districts, `edgewater` and `wynwood`, each a set of whole 256 m tiles with its own slot and lazy chunk. The tile row straddling z 1900 stays with Downtown's district.
- The data hash bumps; `MIAMI_RANGE` no longer decides when these districts load (#1608).

## B5. Does Miami Beach need to match?

**No, and it shouldn't.** Wynwood's north edge (36th Street) lines up with Mid-Beach on the real coast. Extending Miami Beach that far puts land at about z 280 next to Isla Larga's south tip (z 154), only about 130 m apart. That would join the two areas, which the owner ruled out (no road link, open sea between). So the Beach keeps its default (an inlet near 24th Street, part A) and the coasts don't line up. Across the bay from Wynwood you see the channel and Isla Larga instead of Mid-Beach. That's an honest limit of fitting 1:1 Miami beside the existing map.

## B6. Data and the Codex brief

The MI0 pipeline with the wider extent (#1609), lane tags from Geofabrik as in #1450, and **part B of the north brief** (`miami-island/codex-handoff-north/brief.md` in the project files, ingested by #1610): facade records and photos for the landmarks and the Edgewater towers, Wynwood's street character per block, Edgewater's bay edge and the edge interchanges.

**Murals are artworks.** We never copy a real mural or tag. Wynwood's walls use an original or CC0 street-art set applied per wall from the research's colour and coverage notes (#1621), varied by tint, crop and rotation.

## B7. Tickets (#1606 to #1634)

| Ticket | What | Blocked by |
| --- | --- | --- |
| #1606 | Phase issue MI15b | #1584 |
| #1607 | Frame, sea, the Westshore trim and the backdrop keys | #1584, #1585 |
| #1608 | Spawn view, streaming and zone reach | #1607, #1572, #1578, #1361 |
| #1609 | Data: footprints, streets, heights, lanes | #1607, #1608, #1551, #1450 |
| #1610 | Data gap: Codex part B and ingest | #1584 |
| #1611 | Land, Edgewater shore and the north bay | #1607, #1609, #1610, #1571, #1341, #1344 |
| #1612 | Streets and sidewalks | #1609, #1611 |
| #1613 | Blockout, districts and map | #1611, #1612, #1608, #1577 |
| #1614 | Owner review M (checkpoint) | #1613 |
| #1615 to #1620 | Landmarks: Wynwood Walls, Margulies, Museum of Graffiti, Mana Wynwood and the Bakehouse, the Shops at Midtown (parody), the Edgewater tower group | #1614, #1610, #1573, #1571, #1574 |
| #1621 | Wynwood street art set (original and CC0) | #1614, #1610 |
| #1622 to #1631 | Fabric: Edgewater 2, Biscayne corridor 2, Wynwood 5, and the far shell west of I-95 | #1614, #1348, #1360, #1364 |
| #1632 | Streetscape and public realm (reuse) | #1614, #1610, #1443, #1447, #1220 |
| #1633 | City systems | #1612, #1450, #1501, #1503, #1505, #1514, #1312 |
| #1634 | Perf positions, budgets, realism pass, sign-off | everything above, #1479, #1480 |

Order: #1607 → #1608 (**the gate: nothing else lands until spawn holds its budgets**) → #1609 and #1610 → #1611 → #1612 → #1613 → review #1614 → landmarks, art, fabric and streetscape in parallel (three or four agents at a time) → #1633 → #1634. Parts A and B can run side by side after #1584, except that #1607 waits for part A's #1585 (the extent union).

## B8. Questions for the owner (asked on #1584; defaults built)

1. **North limit:** NE/NW 36th Street (default), or on to the Design District at NE 41st (z about -150, closer still to spawn).
2. **The four backdrop keys** in the north bay: remove (default) or move elsewhere.
