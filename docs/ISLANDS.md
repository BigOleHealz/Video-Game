# Islands roadmap

Three new places the owner asked for on 2026-12-04, each built as a group of small PRs. Nothing here is built yet. Each PR is one step that works on its own; the order inside a group is the build order.

## Built so far

- **The map is widened and both eastern islands are there as bare land** (`shared/world/isla-larga.ts`, in every room's world after the base's lands). The plateau's east edge went from x 270 to 820 (`SHELF_BOUNDS`) and the sea's east wall from 452 to 1040 (`BAY_BOUNDS`). The other three sides did not move.
  - **Isla Larga** (the city island): x 176..426, z -150..150, 250 x 300 m, about four and a half times the mainland, 133 m east of the mainland's shore.
  - **Airport island:** x 516..721, z -440..150, 205 x 590 m, 90 m east of Isla Larga. Room for a north-south runway of about 560 m.
  - **What moved with the edge:** the debris field and its sunken plane (placed from the east edge) are now east of the airport island; the three eastern tuna and marlin schools went out with the drop-off; one reef garden moved to mid-channel north of Isla Larga.
  - **What was kept as it was:** every reef, the wooden wreck, the pocket rooms' floor and the mainland's shelf (a test compares the seabed with and without the islands west of Isla Larga's shelf); every seabed outcrop west of the old east wall (the new columns are rolled from a seed of their own); sea life's home waters (they stop at the old edge, x 270, until the islands get their own).
  - **What it cost:** the reef wall's far ring is coarser on Low (9 m, was 6) and High (5.5 m, was 4) to hold their triangle budgets on a perimeter two fifths longer.
  - **Not measured yet:** draw calls, frame time and server memory with the wider sea and the bare islands. Nothing here has been seen in a browser.

- **The Isla Highway reaches Isla Larga** (`isla-larga.ts`: `ISLA_BRIDGE`, `ISLA_ROADS`, `withIslaRoads`). The mainland's street -9 runs on east across the bayfront promenade, over a 133 m bascule bridge (the fourth, built by the same `bridge.ts` as the others) and through the island to its east avenue. The island has a first grid: avenues at x 216, 301, 386 and streets at z -110, -9 (the highway) and 100. Traffic, signals, lamps and map routes follow from the layout's roads, so cars already cross and circulate.
  - **It is two lanes, not a wide highway yet.** `lanes.ts` lays one lane each way whatever a road's width. A four-lane carriageway, an elevated section down the island and ramps need the lane builder changed first: that is the next highway step.
  - **Traffic is spread thinner.** The 48-car cap is unchanged, over about twice the road.
  - The prediction tests' client now has the room's world (it had the bare city, which only mattered once a road crossed the east promenade).

## What has to be settled first

- **Room in the sea: done for groups B and C** (see above). Group A's private island still needs a place.
- **Performance.** Low tier's budget is 300 draw calls (main is kept under 270) and the server is 0.5 CPU / 512 MB. A second city cannot be drawn or simulated all at once. Every group relies on cell streaming: models load near the camera, and traffic, pedestrians and props only run in cells with a player near. Each PR that adds scenery reports draw calls and server tick time.
- **Sea life reshuffles.** Manatee homes are picked among all lands, so every new land moves them (found while adding the sub's dock). Expect the marine tests to need real fixes, not new thresholds.
- **Layout indices.** Buildings, boats and vehicles are numbered by their place in the layout. New ones go on the end, as `CITY_WITH_BASE` does.
- **Art rules.** Reuse the kit and existing models first, then CC0 or CC BY models recorded in `CREDITS.md`. The airline names are parodies; their logos are original marks drawn in code, not copies of any real carrier's.

## A. Private island (boat only)

A small resort island with no bridge. Fourteen PRs.

1. Land, beaches and shoreline; map marker.
2. Residents' docks with moored boats and jet skis.
3. Cart paths round the island.
4. Golf cart (a new drivable vehicle) and its garage.
5. Beach houses.
6. Pools for the houses.
7. Central courtyard garden.
8. Main building with a rooftop patio.
9. Stage and dance floor with a DJ and house music.
10. Dancing crowd, and the bar with its patrons.
11. Casino building.
12. Casino games inside (the existing tables and wallet).
13. Big-yacht docks, and a yacht to moor there.
14. Cave mouth on the fourth side (after the cave PRs in `docs/PLAN.md`).

## B. City island

A long island with room for a large city, joined to the existing city by a highway. Seventeen PRs.

1. ~~Wider sea bounds and the island's land.~~ Done (with the airport island's land).
2. Highway: ~~the bridge from the existing road network~~ and a first street grid (done, two lanes). Still to do: four lanes, the elevated road down the island, on and off ramps.
3. ~~Traffic on the highway and back.~~ Done with the roads; more cars need the cap raised and measured.
4. Street grid for the neighbourhood off the highway (the first three avenues and streets are in; side streets come with the homes).
5. Homes.
6. Businesses (storefronts, a fuel station).
7. Sports complex and fields.
8. Beach: sand, chairs, umbrellas, lifeguard stands.
9. Beachgoers and lifeguards.
10. Boardwalk deck and promenade.
11. Boardwalk casinos (one walk-in, on the existing casino floor; the rest facades).
12. Resorts.
13. Restaurants (one walk-in, built like Caffè Lanterna).
14. Under the highway interchange: tents and the people who live there.
15. Tunnel mouth under the interchange and the sewer below it.
16. Marina docks.
17. Yachts (shared with group A's yacht).

## C. Airport island

A large island further along the same highway, with an international airport. Nine PRs.

1. ~~The island's land~~ (done) and the highway's extension to it.
2. Runway, taxiways and apron.
3. Air traffic control tower.
4. Four airline hangars with their names and logos on them: Shiett Airlines, Deport Air, Divided Airlines, Unamerican Airlines.
5. Terminal building: check-in hall, concourse, gates and jet bridges out to the apron.
6. Car park with parked cars and buses.
7. Planting: lawns, trees and hedges round the terminal and roads.
8. Mudshark Tunnel: an underwater road tunnel from the airport back to the existing city's roads, with a green highway sign reading "Mudshark Tunnel" over each portal.
9. Traffic through the tunnel.

## Open questions for the owner

1. **Where.** The city island is east of the mainland and the airport island east of that (built). The private island is still open: proposed north-west, past the military base.
2. **How big.** "A large city" and "a large runway" against the budgets above: built as 250 x 300 m for the city island and room for a 560 m runway (the base's is 310 m). Bigger means moving the south wall or the east edge again.
3. **Airliners.** Parked airliners at the gates are in scope as scenery. Flyable ones are not in this list.
4. **Sewer.** How far it goes: a short loop under the interchange, or a network under the island's streets.
