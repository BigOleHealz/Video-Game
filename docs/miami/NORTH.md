# Real Miami: the north extension (MI15)

Three parts: **part A**, Miami Beach north of the data edge (MI15a, #1583); **part B**, the mainland through Wynwood and the Design District (MI15b, #1606); and **part C**, the way on to Fort Lauderdale by cut segments (MI16, #1646, plan only).

A later phase of the real-Miami area (spec [docs/MIAMI-ISLAND.md](../MIAMI-ISLAND.md), epic #1207). Written 2026-12-11. The binding technical rules are in [ARCHITECTURE.md](ARCHITECTURE.md); the build order is wave W6 in [ROADMAP.md](ROADMAP.md).

## 0. Update 2026-12-11: Miami moved north of the original map

The owner asked for the Design District as well, and for Miami to keep going north to Fort Lauderdale with the forgettable stretches cut out. At the first position (south of the map) that could not work: Miami's north edge was 1.7 km under Isla Larga. So **all of real Miami moved 12,288 m north** (`MIAMI_ORIGIN` (4500, 4100) → (4500, −8188), [ARCHITECTURE.md](ARCHITECTURE.md) §3). The original map is now south of Miami and nothing lies north of it. What that changes here:

- **Coordinates in this document are packet-local** (Ocean Drive & 5th Street at (0, 0), x east, z south, so north is negative z). World = local + `MIAMI_ORIGIN`. Tickets written before the move quote old world numbers: new world z = old z − 12288, x unchanged; old world − (4500, 4100) = packet-local. Today's data edge, "z 1900" in those tickets, is **local z −2200**.
- **Every collision in part B is gone:** no Westshore trim, the four backdrop keys stay, the bay's south wall stays closed, and the mainland spawn is more than 9 km away. #1607 shrinks to the frame change, and #1608 turns from a spawn gate into the streaming gate for a Miami that is too long to load as one piece.
- **Miami Beach can and should follow the mainland north** (the old §B5 said it couldn't). Both shores of the bay now run to the same latitude, joined by the Julia Tuttle Causeway, so from Wynwood you see Mid-Beach across the water, as in the real city.
- **The frame is one rectangle for both halves.** #1585 adds `MIAMI_CORE_NORTH` to `MIAMI_EXTENT` and `SEA_BOUNDS`: local z about −5380 (snapped to a 256 m tile line, north of the Eden Roc and of the Design District) to −2200, from the west wall at local x −8100 east to about x 1900. The east wall steps east because the real coast runs north-north-east: the beach at 44th Street is near local x 1200, past today's east wall at 860. It is open sea until land is built in it, so stages can land in any order. `MIAMI_NORTH`, `MIAMI_MAINLAND_NORTH` and `MIAMI_BAY_NORTH` from the earlier drafts are not needed.
- **The invented endings are gone.** Part A's inlet near 24th Street and "the canal is the shore" were ways to stop short of Isla Larga. Now each stage simply ends at its data edge (whole footprints, as at local z −2200 today) until the next stage carries on.

**Scope after the move (defaults, on #1584 for the owner):**

| Stage | Covers | Tickets |
| --- | --- | --- |
| A1 | Miami Beach from the data edge to the Collins Canal and about 24th Street: the Convention Center, the Holocaust Memorial, the Botanical Garden, Collins Park, the Collins Avenue hotels to the 1 Hotel | #1583 to #1604, as written |
| A2 | Mid-Beach, 24th to about 47th Street: the canal's north bank, the Bayshore golf course, the Sunset Islands, the Faena district, 41st Street, the Fontainebleau and the Eden Roc; the Julia Tuttle Causeway (I-195) as a driveable crossing | umbrella #1647, split to the ticket standard after #1586's data pull |
| B1 | The mainland from the data edge to NE/NW 36th Street: Edgewater, Midtown, Wynwood | #1606 to #1634, minus the collision work |
| B2 | The Design District (NE 38th to about 42nd Street) and the I-195 interchange at its south edge | umbrella #1648, split after #1609's data pull |
| C | North of the core to Fort Lauderdale, by cut segments | #1646 (plan and owner picks; nothing built until the precision gate #1645) |

"Arts District" in the owner's ask is read as the Design District (B2). The other two readings are covered anyway: the Arts & Entertainment District around the Arsht Center is in today's data and B1, and the Wynwood Arts District is B1.

The latitudes for A2, B2 and part C come from map arithmetic (street latitudes turned into metres), not from a data pull. #1586 and #1609 replace them with measured numbers.

## 1. Why, and when

On 2026-12-11 the owner left the Miami Beach Convention Center, the Holocaust Memorial and the Botanical Garden out of the current build, because they lie north of the data edge, and asked for a separate phase to extend the data north. **The owner wants the south part finished first.** So MI15 starts after MI14 (#1206), or earlier if the owner says so. The checkpoint #1584 (owner go) blocks every MI15 ticket.

## 2. Where the edge is today, and the real geography

- Today's data is clipped at **local z −2200**, the north wall of `MIAMI_SEA`. On Collins Avenue that is just north of the Shelborne (1801 Collins); on Washington Avenue it is about 18th Street.
- The spec (§3) assumed the Collins Canal ran about 300 m north of 17th Street. **That is wrong.** An Overture pull on 2026-12-11 shows the canal runs diagonally along Dade Boulevard, from Biscayne Bay at about local (−1310, −1830) north-east to Lake Pancoast at about (425, −2860). It crosses the data edge near x −760.
- So the current edge cuts straight through the Convention Center (which runs from about z −2060 north to z −2550), Pride Park and the Shore Club, and may leave a wedge of land north of the canal west of x −760.
- North of the canal is Mid-Beach (the golf course, the Sunset Islands); east of Lake Pancoast, Collins Avenue and the beach carry on north without a break.

| Place | Packet-local (x, z), approximate | Source |
| --- | --- | --- |
| Miami Beach Convention Center | centroid (−175, −2310), about 86,700 m², 27.4 m | Overture building |
| Holocaust Memorial | (−445, −2304) | Overture place |
| Miami Beach Botanical Garden | x −436..−334, z −2402..−2251 | Overture land use |
| Pride Park | x −480..−328, z −2224..−2074 | Overture land use |
| Collins Park (Bass Museum) | x 113..452, z −2580..−2375 | Overture land use |
| The Setai tower | (357, −2312), about 117 m | Overture building |
| Shore Club | (323, −2240) | Overture place |
| W South Beach | (432, −2539), about 70 m | Overture building |
| 1 Hotel South Beach | (450, −2730) | Overture place |
| Collins Canal | bay mouth (−1310, −1830) to Lake Pancoast (425, −2860) | Overture water |

These are from a throwaway pull; #1586 rebuilds them properly with provenance.

## 3. Scope of stage A1

**In:** the land south and east of the Collins Canal from the data edge (local z −2200) north to the canal, and the barrier strip east of Lake Pancoast to about 24th Street, just north of the 1 Hotel. About **119 footprints** (99 with a height in Overture). Landmarks:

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

Miami Beach City Hall (17th Street) is south of the data edge and stays in MI7 on #1434.

**Out of A1, in A2:** Mid-Beach and everything north of the canal, the bridges over the canal, and the Julia Tuttle Causeway. (Before the move these were out for good, because Mid-Beach would have touched Isla Larga.)

**The edge of A1:**
- **West and centre:** the Collins Canal with its real south bank and seawall along Dade Boulevard. Until A2 builds the north bank the canal opens onto the sea of `MIAMI_CORE_NORTH`, and the bridges' south approaches end in turnarounds.
- **East:** the barrier strip ends at A1's data edge just north of the 1 Hotel, as plain land cut at a tile line with a seawall, the way Miami Beach ends at local z −2200 today. No inlet is invented: A2 carries the land on.
- **Footprints are never clipped:** a building is in or out whole, by its owner point.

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

- **One new rectangle, `MIAMI_CORE_NORTH`** (§0), joins `MIAMI_SEA` in `MIAMI_EXTENT` and in `SEA_BOUNDS`, so `seaWalls()` and the airspace follow with no special case. The data clip, the respawn region, the map tiles' coverage and every "is this Miami" check read the union (#1585). `MIAMI_SEA`'s north wall between the two rectangles disappears from `seaWalls()` because the general outline drops shared edges; `MIAMI_CHANNEL` and everything south are untouched.
- **Nothing on the original map is affected.** The extension grows away from it. The zone-reach worry of the earlier draft (Isla Larga 1.1 km away) is gone.
- **Miami is now too long to treat as one piece.** With the core north it runs about 8.8 km north to south. `MIAMI_ZONE_REACH` and `MIAMI_RANGE` are distances to *any* Miami coast, so a player in Brickell would keep Mid-Beach's colliders and tiles alive. Per-tile residency (#1572) and per-district lazy chunks (#1361) are required before any A or B content lands; #1608 is the gate that proves them (server memory and fill time with a player at each end, client download per district).
- **The grid (#1569)** needs no change: cells and tiles are world `floor(x/64)`, and the move kept every existing building in its cell and tile. New districts are sets of whole tiles: `collins-park` (A1; the tile row that straddles the data edge stays in `south-beach`), `mid-beach` (A2), `edgewater` and `wynwood` (B1), `design-district` (B2), each with its own slot and lazy chunk.
- **Data hash and range:** the data hash (#1578) bumps.
- **New data is committed in packet-local metres** ([ARCHITECTURE.md](ARCHITECTURE.md) §3, #1644); every data file says `"frame": "packet-local"` and names its position keys in `tools/miami/frame-fields.json`.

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

Nothing, until MI15 starts. South tickets that stop at "the data edge" (written as "z 1900" before the move; local z −2200) stay as written: #1443 and #1444 (Collins and Washington Avenues), #1427 (the Shelborne), #1513 (map tiles), #1534 (banner plane), #1312 (respawn), #1421 (horizon strip), #1344 (bathymetry). MI15's #1602 and #1603 extend their rules north afterwards. The spec's §3 line about the inlet "300 m north of 17th Street" is corrected in place. MI11's backdrop tickets (#1307, #1421) no longer meet the Westshore backdrop on the west side: Miami's mainland backdrop closes its own coast.

## 8. Questions for the owner (part A)

**How far north in this phase?** Default (built unless you say otherwise): stage A1 to the Collins Canal and about 24th Street first, then stage A2 through Mid-Beach to about 47th Street (the Fontainebleau and the Eden Roc), matching the mainland's Design District. Alternative: stop the Beach at A1 and leave Mid-Beach as open sea across from Wynwood. The answer is recorded on #1584. What lies north of 47th Street is part C.

---

# Part B: the mainland to Wynwood and the Design District (MI15b)

## B1. What and why

On 2026-12-11 the owner asked for Miami to extend "at least up to Wynwood". That is the mainland north of Downtown: Edgewater on the bay, the north end of the Arts & Entertainment District, Midtown and Wynwood. Like part A it waits for the south part and the owner's go (#1584). Phase issue #1606.

## B2. Where it lands

| Place | Packet-local (x, z), approximate |
| --- | --- |
| Today's data edge (MIAMI_SEA north wall) | z −2200 (about NE 17th Street) |
| Margaret Pace Park (already in the data) | (−5426, −2025) |
| NW 20th St & N Miami Ave | (−6390, −2323) |
| Wynwood Walls | (−6818, −2910) |
| Margulies Collection | (−7337, −2998) |
| Paramount Bay (about 168 m) | (−5611, −2412) |
| Edgewater bay shore at NE 30th St | (−5392, −3104) |
| The Shops at Midtown Miami | (−6268, −3697) |
| NE 36th St & Biscayne Blvd | (−5747, −3822) |
| NW 36th St & I-95 | (−7602, −3811) |
| Rubell Museum (out by default: west of the west wall at x −8100) | (−8274, −2602) |
| Design District, NE 42nd Street (estimate from latitude) | z about −4400 |

**Scope of stage B1:** from the data edge north to NE/NW 36th Street (local z about −3900), from the bay shore west to the Miami sea's west wall (local x −8100, about 450 m past I-95). About **2,350 footprints** in a 2026-12-11 Overture pull: Edgewater about 390, the Biscayne corridor and Midtown about 390, Wynwood about 990, west of I-95 about 580 (far shell only). **Stage B2 (in since the owner asked for it on 2026-12-11):** the Design District, NE 38th to about NE 42nd Street, with the I-195 interchange at its south edge, which is where the Julia Tuttle Causeway (stage A2) lands. **Out:** I-95 west of the interchange (solid scenery at the edge) and, by default, the Rubell Museum in Allapattah: since the move it costs only its own tiles (the west wall would move to about x −8400), so it is an owner option rather than a collision.

## B3. What it collides with: nothing, since the move

At the south position the real mainland north of Downtown fell on ground the game already used, and the earlier draft of this section listed four fixes. **All four are cancelled:**

1. ~~Trim the Westshore backdrop to z 200.~~ The Westshore is 10 km south of Wynwood now and stays as it is.
2. ~~Remove the four backdrop keys~~ (Coral Key, the backdrop Star Island, Pelican Key, Heron Key). They stay.
3. ~~Open the bay's south wall with `MIAMI_BAY_NORTH`.~~ The bay is closed to the south again; the real north bay is plain sea inside `MIAMI_CORE_NORTH`.
4. ~~The spawn gate.~~ The mainland spawn is more than 9 km from any Miami land. **#1608 keeps its place in the order but changes its job:** it proves per-tile streaming for a long Miami (§5) instead of protecting the spawn view.

#1607 is now only: confirm the west wall and the north wall of `MIAMI_CORE_NORTH` for the mainland side against the data pull (whole tiles, footprints never clipped), and the edge treatment at I-95.

## B4. Frame, sea and grid

- The mainland uses the same `MIAMI_CORE_NORTH` rectangle as the Beach (§0, §5). No separate extent or sea.
- Three new districts, `edgewater`, `wynwood` and `design-district`, each a set of whole 256 m tiles with its own slot and lazy chunk. The tile row straddling the data edge stays with Downtown's district.
- The data hash bumps; these districts load per tile by distance (#1608), never by `MIAMI_RANGE`.

## B5. Does Miami Beach need to match? Yes, now it can

At the south position the answer was no: Mid-Beach would have sat 130 m from Isla Larga. With nothing north of Miami, the Beach runs north with the mainland (stage A2), the bay between them is the real bay at its real width, and the Julia Tuttle Causeway crosses it. Build order between the two shores is free; until A2 lands, the view east from Wynwood is open water.

## B6. Data and the Codex brief

The MI0 pipeline with the wider extent (#1609), lane tags from Geofabrik as in #1450, and **part B of the north brief** (`miami-island/codex-handoff-north/brief.md` in the project files, ingested by #1610): facade records and photos for the landmarks and the Edgewater towers, Wynwood's street character per block, Edgewater's bay edge and the edge interchanges.

**Murals are artworks.** We never copy a real mural or tag. Wynwood's walls use an original or CC0 street-art set applied per wall from the research's colour and coverage notes (#1621), varied by tint, crop and rotation.

## B7. Tickets (#1606 to #1634)

| Ticket | What | Blocked by |
| --- | --- | --- |
| #1606 | Phase issue MI15b | #1584 |
| #1607 | Mainland walls of `MIAMI_CORE_NORTH` and the I-95 edge (the Westshore trim and backdrop keys are cancelled) | #1584, #1585 |
| #1608 | Streaming gate: per-tile residency and per-district chunks for a long Miami | #1607, #1572, #1578, #1361 |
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

Order: #1607 → #1608 (**the gate: nothing else lands until a player at one end of Miami costs nothing at the other**) → #1609 and #1610 → #1611 → #1612 → #1613 → review #1614 → landmarks, art, fabric and streetscape in parallel (three or four agents at a time) → #1633 → #1634. Parts A and B can run side by side after #1584, except that #1607 waits for part A's #1585 (the extent union). Stage B2 (#1648) follows B1's review #1614; stage A2 (#1647) follows A1's review #1591.

## B8. Questions for the owner (asked on #1584; defaults built)

1. **North limit:** the Design District to about NE 42nd Street (default since 2026-12-11, stage B2). Alternative: stop at NE/NW 36th Street.
2. ~~The four backdrop keys.~~ No longer a question: they stay.
3. **The Rubell Museum** (Allapattah, 170 m west of the west wall): out (default) or in, which moves the west wall of the north rectangle about 300 m west.

---

# Part C: on to Fort Lauderdale by cut segments (MI16, plan only)

## C1. The idea

The owner (2026-12-11): Miami keeps going north into Fort Lauderdale, with the forgettable parts between cut out. Las Olas Boulevard is about 38 km north of 5th Street, four times the length of everything specced so far, so most of it must go. The frame rule is in [ARCHITECTURE.md](ARCHITECTURE.md) §3: **kept stretches stay exactly 1:1, each in its own segment with its own origin (a multiple of 256 m from `MIAMI_ORIGIN`), and a 512 m invented seam joins one to the next.** You drive up Collins Avenue, cross a seam (a short run of generic beach town, or a bridge over an inlet) and come out in the next kept stretch.

## C2. Candidate stretches (defaults for the owner to change; latitudes are estimates)

| | Stretch | Real local z | Length | Why keep or cut |
| --- | --- | --- | --- | --- |
| S0 | **Miami core**: South Pointe to Mid-Beach and the Design District | 3400 to −5380 | 8.8 km | Parts A and B |
| cut | North Beach, Normandy Isle, Little Haiti, the Upper East Side | −5380 to −11300 | 5.9 km | Low-rise and residential; few places a visitor would name |
| S1 | **Bal Harbour, Haulover and Sunny Isles**: Surfside, the Bal Harbour Shops, Haulover Inlet and its sandbar, the Sunny Isles tower wall, Oleta River | −11300 to −18600 | 7.3 km | The inlet and sandbar are boat country; the tower wall is a skyline of its own. Could shrink to Haulover and Sunny Isles only (5.4 km) |
| cut | Golden Beach, Aventura, Hallandale, Hollywood, Dania Beach | −18600 to −34900 | 16.3 km | The longest cut. Cameos to consider instead of the whole stretch: the Hollywood Broadwalk, or the Guitar Hotel as a far landmark on the western horizon (it stands 8 km inland) |
| S2 | **Fort Lauderdale**: Port Everglades and its inlet, the 17th Street Causeway, Las Olas, the beach to Sunrise Boulevard, downtown and the canals | −34900 to −40400 | 5.5 km | The destination |

**Where that lands in the world:** S0 ends at world z −13568. With 512 m seams and lengths snapped to tiles, S1 runs from about z −14080 to −21380 and S2 from about −21890 to −27400. S2 also shifts about 1.5 km west in x so its beach lines up with the seam (the real coast drifts about 2.9 km east between South Beach and Fort Lauderdale). Kept 1:1 ground: about 21.6 km of the real 43.8.

## C3. What has to be true first

1. **The precision gate (#1645).** 32-bit positions step by 2 mm between 16 and 32 km from the world origin. S1's north half and all of S2 are in that band. Nothing is built north of world z −16384 until the gate has measured parked and driven cars, stairs, stacked debris and camera shimmer there. If it fails, the fix is a rebase design (camera-relative rendering and zone-local physics), which is a project of its own, or shorter stretches. **Measured 2026-12-12 ([precision.md](precision.md)): fine to −16384; the 2 mm band is "fine with named fixes"** (slow walking and slow stair climbs lose up to one 2 mm step a tick, near-camera geometry steps 2 mm; vehicles, boats, aircraft, debris and parked cars unaffected). The owner accepts those numbers or the rebase (#1679) comes first.
2. **Source data in packet-local metres (#1644)**, so a segment's origin is one table row, not a data rewrite.
3. **The segment table in the frame** (#1646): `miamiToWorld` and `miamiToLocal` by local z band, tools dropping points inside a cut, per-segment districts.
4. **Streaming per tile (#1608)**, proven on the core first.
5. **The south and the core north finished**, unless the owner reorders.

## C4. Questions for the owner (asked on #1646; nothing is built on them yet)

1. **Which stretches to keep.** The table above is a first guess from the map, not local knowledge. Say which places between Mid-Beach and Fort Lauderdale you would miss, and which you would not.
2. **How the seams should feel:** a short generic stretch you drive through (default), or a hard jump with a road sign ("Fort Lauderdale 12 mi") and a fade.
3. **How much of Fort Lauderdale:** the beach, Las Olas and the port (default), or also inland to downtown's towers and the airport.
