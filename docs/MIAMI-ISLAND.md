# Real Miami: a separate 1:1 area north of the map (spec)

> **Architecture contract:** [docs/miami/ARCHITECTURE.md](miami/ARCHITECTURE.md) locks the module boundaries, data schemas and runtime contracts every phase builds on, and lists the fix-first tasks (#1569-#1578) from the 2026-12-11 audit.

Status: **spec only** (2026-12-10). Nothing is built until the owner says go. Epic: #1207; phase issues are listed at the end. This document is the single source of context for every build agent and session that works on it: read it top to bottom before touching the area, and update it (not a side note) when a decision changes.

Plan image (to scale, north up): [`miami-island.svg`](miami-island.svg). It was drawn for the first position, south of the map: the layout inside Miami is unchanged, but the original map now lies to its south (§3). A version with every research footprint drawn is in the project files (`miami-island/plan-with-footprints.png`); it is not in the repo because those footprints are county-derived (see Rights).

## 1. What the owner asked for

1. A real Miami recreation built from the research packet: South Beach from 5th to 17th Street, and the Brickell/Downtown riverfront, at **1:1 metre scale**.
2. As a **brand-new separate area**, not mixed into the existing map. Location is ours to choose ("completely south of the current one, or maybe north, or whatever you think is better").
3. Reuse existing assets where it makes sense.
4. A spec detailed enough that later agents and sessions don't lose context.

The owner's draft build brief (2026-12-10), kept verbatim because every phase answers to it:

> Build the first playable Miami map pass in BigOleHealz/Video-Game. Use the research packet pinned to commit 7bc65fbefd09a31fcc61c169542a20e946df730a.
>
> https://github.com/BigOleHealz/Video-Game/tree/7bc65fbefd09a31fcc61c169542a20e946df730a/docs/miami-recreation/data
>
> Read README.md, requirements.md, visual-specifications.md, and measurement-notes.md before editing. Inspect the existing map and work in an isolated branch. Preserve unrelated work and existing gameplay.
>
> Start with South Beach from 5th to 17th Street and the Brickell/Downtown riverfront. Use the packet's 1:1 metre scale and shared origin at Ocean Drive and 5th Street. Prioritize the Ocean Drive–Lummus Park–beach sequence, the Miami River mouth and Brickell Key, the major crossings, and the skyline visible from the bay. Use the Clevelander, Breakwater, and Miami Tower spot checks to catch scale and placement errors early.
>
> Use the proposed game skyline. Show Waldorf Astoria, Cipriani, and Baccarat completed. Show visible cranes and exposed unfinished floors at Okan Tower, 1428 Brickell, and Mercedes-Benz Places. Keep those appearance choices separate from factual 2026 status and measured roof heights.
>
> Keep estimated dimensions and unresolved locations traceable. Use county data as research reference and keep county-derived assets out of shipping builds until commercial reuse is cleared. See rights.md.
>
> Build and verify the pilot before expanding. Capture comparison views from Ocean Drive, Lummus Park, the Miami River, and Biscayne Bay. Report what you built, checked, and approximated. Leave merge and deployment for my review.

**Merge rule for this area:** build PRs are **not merged without the owner's word** (the brief says so, and main auto-deploys to the live site). Doc and spec PRs merge on `CI passed` with `[skip render]`.

## 2. The research packet (what we have)

The [research packet](miami-recreation/data/README.md) and [Biscayne Bay island supplement](miami-recreation/data/islands/README.md) live under `docs/miami-recreation/data/`. The original pilot and expanded island snapshots remain pinned at `7bc65fbefd09a31fcc61c169542a20e946df730a` and `a8a17c91f793fa33cd3088fee13999da86aafa6b`. The owner's approval to archive the packet on main covers research reference files. The shipping-source rules in section 5 still apply.

| File | Records | Use |
| --- | ---: | --- |
| `buildings-southbeach.geojson` | 1,637 | Roof-part polygons, West Ave to the Atlantic, ~5th–17th St. 1,536 county-model heights, 5 NOAA LiDAR, 96 estimates. Local x −1059..395, z −1955..18. |
| `buildings-brickell.geojson` | 2,005 | Rickenbacker to I-395, bay to I-95. 891 county heights, 2 LiDAR, **1,112 estimates**. Local x −7524..−4950, z −1912..2945. |
| `streets.geojson` | 1,559 | Centrelines with lanes, one-way and measured pavement widths (1,215 measured, 344 lane estimates). |
| `landmarks-southbeach.csv` | 20 | Ocean Drive / Collins hotels with heights, styles, colours, Commons photos. Park Central, Delano and Congress heights unresolved. |
| `landmarks-brickell.csv` | 70 | Every tower ≥150 m plus named landmarks: published/planned heights, LiDAR roofs, `observed_2026_status`, `game_appearance_proposal`, crown and night-lighting notes. 42 rows lack a verified photo. |
| `nightlife-southbeach.csv` | 10 | Mango's, M2, Twist, Palace, Kill Your Idol, Lost Weekend, Clevelander, Club Deuce, Abbey, Bodega. No Brickell nightlife. |
| `parks-beach.geojson` | 8 | Lummus and Flamingo parks, beach area, Beachwalk, dune reach, Española Way. |
| `shoreline-cusp.geojson` | 226 | NOAA CUSP shoreline: bay, river mouth, Brickell Key, Watson/Star/Palm/Hibiscus, Dodge (PortMiami), Fisher, Virginia Key. |
| `coastal-section-controls.csv` | 3 | Visible-sand widths ~103, 134, 112 m with DEM elevations. |
| `bridge-deck-controls.csv` | 76 | LiDAR deck elevations on MacArthur (both carriageways, 6.9–22.3 m NAVD88), South Miami Ave pair, Brickell Key Dr, Brickell Ave bridge. |
| `rail-*` | 108 + 49 | Metrorail/Metromover/MIA Mover GTFS shapes and stops, guideway heights at the river. |
| `tower-roof-controls.csv` | 7 | LiDAR roof samples (Rise, EAST, Reach, Flatiron, Echo, 1450 Brickell, Jade). |

Frame: origin **Ocean Drive and 5th Street** (WGS84 −80.1319218, 25.7746580), UTM 17N. Local `x = E − 587042.398`, `z = 2851015.762 − N`, metres; x east, z south, y up (same handedness as the game). NAVD88 elevations are absolute.

The island supplement adds 4 m bare-earth terrain for 17 areas, 5,556 building footprint parts, 1,084 street segments, 219 bridge deck samples and 34 landmark and waterfront controls. The original pilot gaps include continuous terrain outside the new island coverage, water and bathymetry, seawall geometry, surveyed dune lines, bridge undersides, station envelopes, distinct new tower shafts, and detailed South Pointe coverage. See the [island placement checks](miami-recreation/data/islands/requirements.md#placement-checks).

**Scale check (correcting earlier rough numbers):** South Beach 5th–17th is about **1.95 km** north–south and 1.45 km from West Avenue to the sand. Brickell/Downtown is **2.6 km × 4.9 km**. Brickell's easternmost footprints (local x −4950) to South Beach's West Avenue (−1059) is about **3.9 km of open bay**. With the bay, the islands between and a margin, the new area is about **9 km × 5.6 km**: bigger than the whole current world (about 5.9 × 3.8 km), though most of it is water.

## 3. Where it goes: north of the original map, lined up above the barrier island

**Choice (changed 2026-12-11): north of the original world, with Ocean Drive and 5th Street at world `(4500, −8188)`** (`MIAMI_ORIGIN`). Every packet coordinate maps to the world by `world = local + MIAMI_ORIGIN`; nothing is rotated or scaled. The first choice was south of the map, at `(4500, 4100)`; MI0, MI1 and MI3 were built there and moved by exactly 12,288 m (48 whole 256 m tiles) with `tools/miami/py/reframe.py`.

Where that puts things (packet-local metres are the same numbers anywhere; world = local + origin):

| Part | Packet-local x, z | World x | World z |
| --- | --- | --- | --- |
| South Beach detail area (West Ave to the Atlantic, 5th–17th) | −1059..395 (sand to ~500), −1955..18 | 3441..4895 | −10143..−8170 |
| Brickell/Downtown detail area | −7524..−4950, −1912..2945 | −3024..−450 | −10100..−5243 |
| Miami sea (`MIAMI_SEA`) | −8100..860, −2200..3400 | −3600..5360 | −10388..−4788 |
| Channel joining it to today's sea (`MIAMI_CHANNEL`) | | 560..5360 | −4788..−3300 |

Why north (the owner's call, 2026-12-11: "it's got to keep going north"):

- **Miami has to grow north, and the map was in the way.** The owner wants Wynwood, the Design District and, later, Fort Lauderdale (with the forgettable stretches between cut out). At the south position Miami's north edge sat 1.7 km under Isla Larga, and every extension north needed a workaround: the Westshore backdrop trimmed, four backdrop keys removed, the bay's south wall opened, Miami land 1.3 km from the mainland spawn, and Miami Beach unable to follow the mainland north. With Miami north of the map, **nothing lies north of it at all**. Every extension is a plain rectangle of new sea and land ([docs/miami/NORTH.md](miami/NORTH.md)).
- **Nothing to collide with.** The north edge of the original world is the wetland annex wall at z −3300 (Sawgrass Island reaches z −2990, North Point z −3003, the Northgate backdrop z −4000 west of x 452). Miami's sea starts at z −4788.
- **It still reads like real geography.** x did not change: South Beach's Atlantic beach (world x ~4950–5000) lines up with the barrier island's Atlantic beach (the Strip and North Point, ~5015), now to the south of it, so the chain runs Isla Larga, the Strip, North Point, open sea, then Miami Beach.
- **Still separate, and now invisible to the original map.** About **3.8 km of open sea** lies between North Point's tip and South Pointe (3.0 km to Fisher Island), with **no road link**. Every land of the original map is more than 2 km from Miami's coast, so nobody there wakes the server's Miami zone or downloads Miami's client chunk (a test holds this).
- **The cost of north:** Miami is further from the mainland spawn (about 9 km to South Beach instead of 2 to 4), so boats take longer (a jet ski needs about 2 minutes from North Point, 5 from the city) and the lobby start and the ferries matter more. Virginia Key and Key Biscayne, south of the Miami sea, are not reserved. Coordinates are bigger, so 32-bit precision sets a limit further north (ARCHITECTURE.md §3).
- **Rules kept:** the airport island (x 160..750, z 240..445), the brother's Cayo Pilar and the casino pocket rooms are nowhere near; the bay's south wall at z 520 is whole again and the four backdrop keys south of it stay as they are; the barrier island and the Strip are unchanged.

Rejected alternatives: staying south and shifting Miami further south (it works for collisions, but "north" would then grow toward the map again and the mainland spawn would sit between Miami and Fort Lauderdale's direction); a separate world per room (every system reads the world from module constants today, so making the world a room parameter is a refactor of most of `shared/world`, and players couldn't fly or sail over); east past the Atlantic (puts the mainland Brickell east of an ocean beach, which is backwards).

**The gap and the edges.** Real Miami Beach carries on north of 17th Street and the mainland carries on west of I-95 and north of I-395. Rules (from the review of how far regions work):

- **No far region inside or touching the Miami sea.** Far regions (`shared/world/regions.ts`) have no colliders ("none is reachable"), aircraft are pushed back 150 m short of their shores (`aircraft.ts` `FAR_LAND_SOFT`), and every authored outline goes through `moveIn()`, which would shift 1:1 coordinates. So **everything inside the Miami walls is a real `Land`** (solid, outlined), never a far region, and Miami never goes through `moveIn`.
- **Miami Beach ends at the data edge** (packet-local z −2200, about 18th Street) until the north extension, which carries it on north with nothing in the way.
  - *Correction 2026-12-11:* the Collins Canal is not 300 m north of 17th Street. It runs diagonally along Dade Boulevard from the bay at about packet-local (−1310, −1830) to Lake Pancoast at about (425, −2860), so the data edge at local z −2200 cuts through the Convention Center, Pride Park and the Shore Club. Until the north extension (MI15, [docs/miami/NORTH.md](miami/NORTH.md)) the land ends at that edge.
- **The mainland beyond the detail area** (Little Havana and the Roads west and south-west of Brickell, Edgewater north of Downtown) is real `Land` up to the sea wall, with low-detail solid massing (the kit's far shell from the same footprint source) and roads that end in closed ramps or dead ends. Past the west wall it may continue as a far region of Miami's own (since the move there is no Westshore backdrop to meet: MI11 closes that backdrop's coast itself); exempt the seam from `farLandEdge` so aircraft over playable Brickell aren't pushed back. Nothing goes past the north wall: that is where the north extension grows.

**What's in the new area besides the two detail districts** (lower detail): the MacArthur Causeway (driveable, it links South Beach to Downtown), Watson Island, Star, Palm and Hibiscus Islands, Dodge Island (PortMiami: cranes, cruise ships) and Fisher Island, all **real solid `Land`s** with real outlines and low-detail dressing (not playable destinations yet, but boats run aground on them and players can land), the Venetian Causeway and the Rickenbacker Causeway as short driveable stubs that end at the edge, and South Pointe (south of 5th St, not in the packet: a simplified park and the Government Cut jetty from Overture/OSM).

## 4. Getting there

No road connects the two areas (the owner's "don't mix"). Ways in:

1. **Lobby spawn choice:** Free Roam rooms get "Start in Miami" next to the usual spawn, and `?at=` places (below) drop you straight in. **Respawn in Miami** for players who die there: today `Combat` respawns everyone through `room.spawnPoint()` (the mainland spawn), so MI12 adds a per-player respawn region.
2. **Ferry (fast travel):** a water-taxi dock on the barrier island (North Point's pier is the natural one since the move; Isla Larga town as well) and one at the city's waterfront, each with a "Ferry to Miami Beach / Downtown Miami" prompt (`pressHint`, plus a phone button). The server moves the player (and only on foot) to the matching Miami dock (Miami Beach Marina on the bay side by 5th St, Bayside on Downtown's waterfront) after a short fade; the reverse trip from the Miami docks. Server-authoritative: it validates the dock and the cooldown, like `?at=`.
3. **Drive a boat or fly.** The channel joins the seas, so jet skis (36 m/s: about 2 minutes from North Point to South Pointe, about 5 from the city), boats, helicopters and jets can make the trip; from the original map Miami is past the fog, so the map and a waypoint are the guide (a distant skyline silhouette from North Point is MI11's to add).

A long causeway (a Rickenbacker-style road link) is a possible later add if the owner wants driving between the two; it is not in this plan.

## 5. Rights: what may ship

The packet's `rights.md` (read it): county GIS layers (footprints, 2015 3D heights, streets, pavement edges, parks, beach areas, bridges) are public downloads, but **commercial reuse of derived geometry in a paid game is not confirmed**. NOAA LiDAR, DEM, orthophoto (CC0) and CUSP shoreline (no constraints, credit NOAA NGS) are clear. Commons photos carry per-file licences. The repo is public and main deploys to the live site, so **anything on any branch is published**: there is no "private prototype branch" here.

So the shipping data is built from clean sources from day one:

| Layer | Shipping source | Notes |
| --- | --- | --- |
| Footprints | **Overture Maps buildings, OSM-sourced features only** (ODbL), read straight from `overturemaps-us-west-2.s3.amazonaws.com` GeoParquet with a bbox filter (DuckDB with range reads). Reachable from cloud threads (checked 2026-12-10). | Miami-Dade's footprints were imported into OSM in 2016 (the Large Building Import) and topped up in 2018, so OSM shapes should match the county's closely; MI0 measures the match. Overpass (overpass-api.de) still resets connections from cloud threads. Attribution "© OpenStreetMap contributors" in `CREDITS.md`; the derived footprint file in the repo is ODbL. |
| Heights | **Our own measurement from NOAA 2021 LiDAR** (CC0), per footprint: class-6 roof P90 minus class-2 ground P50 in a ring, the packet's own method. COPC tiles on `noaa-nos-coastal-lidar-pds.s3.amazonaws.com` (reachable), read by range. Fallbacks in order: OSM `height`, OSM `building:levels` × 3.2 m, published heights (CVU and developer pages are facts), area-based estimate. | Every value carries its source. For towers finished or changed after 2021, use the published height. |
| Streets, widths, one-way | Overture transportation segments (OSM-sourced). Widths: OSM `width`/`lanes`, else lanes × 3.3 m plus parking. | County widths may be used as a cross-check in a local report only. |
| Shoreline, river, islands | NOAA CUSP (the packet's file is CUSP: usable), simplified. | |
| Parks, beach, paths | OSM/Overture land use and paths. | |
| Bridge decks | NOAA LiDAR elevations from the packet's deck table, re-stationed along OSM bridge ways (the table's x/z axes come from county Bridge GIS) + FHWA public inventory lengths and widths. | |
| Landmark facts | Heights, years, styles, statuses from the packet's CSVs are facts with public sources: usable. | Positions come from the OSM footprint (the packet's `site_x/z` are partly county-derived: cross-check only). Photos stay links (in the issue), never in the repo. |
| Rail (Metrorail, Metromover) | OSM railway ways and stations (ODbL). | The packet's GTFS shapes are county data with no game licence: cross-check only. Guideway heights from its LiDAR samples are fine. |

**County data's role:** an offline cross-check only (a tool that prints how far each shipping footprint and height is from the county's), never an input to built files. If the owner gets written permission from the county (`gis@miamidade.gov`), MI0's importer can switch source with one flag.

## 6. Data model and traceability (owner rule: estimates and unresolved locations stay traceable)

MI0 writes `assets/miami/` (built into compact binary by the asset pipeline) and the shared code reads it by manifest id. Each building record:

```ts
interface MiamiBuilding {
  id: string;                    // stable: 'sb-<osm way id>' or 'bk-<osm way id>'
  district: 'south-beach' | 'brickell' | 'downtown' | 'south-pointe' | ...;
  outline: [number, number][];   // world metres, after MIAMI_ORIGIN
  roofM: number;                 // the height we build to
  roofSource: 'lidar-2021' | 'osm-height' | 'osm-levels' | 'published' | 'planned' | 'estimate';
  roofConfidence: 'measured' | 'published' | 'estimated';
  landmark?: string;             // key into the landmark table
}
interface MiamiLandmark {
  key: string;                   // e.g. 'clevelander'
  realName: string; realAddress: string;
  gameName: string;              // parody name shown in game
  status2026: string;            // FACT, copied from the packet's observed_2026_status
  statusEvidenceDate: string;
  appearance: 'existing' | 'future-complete' | 'construction' | 'cleared-lot' | 'omit';  // GAME CHOICE
  measuredRoofM?: number; publishedHeightM?: number; plannedHeightM?: number;  // kept apart, never merged
  sources: string[];             // URLs
}
```

- **Packet to game appearance:** `existing_completed` → `existing`, `future_complete` → `future-complete`, `cranes_unfinished_floors` → `construction`, `omit_proposed` → `omit`, `undecided` → `existing` massing at its 2021 LiDAR state if built then, else `omit` (listed in the register). `cleared-lot` is ours (Mandarin Oriental).
- **Appearance is never the status.** The three completed-in-game towers keep `status2026: 'under_construction'` (Waldorf, Baccarat) or `'structurally_topped_out'` (Cipriani) beside `appearance: 'future-complete'`. A test fails if any landmark's appearance is set without its status, or if a status is edited to match an appearance.
- **The approximations register:** `docs/miami/approximations.md`, generated by MI0's tool and updated by each phase: every estimated height, every footprint that didn't match, every landmark placed from a point rather than a footprint, every appearance choice, and every visual approximation a phase made (shaft footprints guessed from photos, invented storefronts, vegetation density). A unit test fails if a building with `roofConfidence: 'estimated'` is missing from it.
- **Unresolved items carried in from the packet:** Park Central, Delano main tower and Congress roof heights; Raleigh outside the footprint pilot; 42 Brickell towers without a photo; Brickell City Centre's three shafts share one podium polygon (use the three LiDAR roof samples as shaft centres); North Squared is **omitted** (proposed only); the Mandarin Oriental on Brickell Key was demolished in April 2026; the packet says treat its footprint as legacy geometry, and **our appearance choice is a cleared, fenced lot** (in the register; the two replacement towers stay undecided); the Raleigh (1775 Collins) is outside the packet's footprint pilot but inside our land tail, so it comes from OSM like everything else; 1,112 estimated Brickell heights (MI0's LiDAR pass should replace most).

### Spot checks (run in MI0 as tests, and in MI3 in the game)

| Check | Value | Where (local → world) |
| --- | --- | --- |
| Clevelander main roof | 20.53 m above ground (LiDAR) | (98.37, −673.52) → (4598.37, 3426.48) |
| Breakwater main roof | 15.78 m (separate lower part 11.33 m; the sign tower is separate from the roof) | (84.30, −589.34) → (4584.30, 3510.66) |
| Miami Tower | county model roof part 184.10 m; architectural top 190.5 m | (−5959.72, 313.20) → (−1459.72, 4413.20) |
| Carlyle | 16.07 m | 1250 Ocean Dr |
| Brickell City Centre | Rise 158.28, EAST 156.06, Reach 158.36 m roofs | three separate shafts |
| Four Seasons, Panorama | 236.7, 252.0 m roofs | |

Tolerances: position within 3 m of the packet's centroid (shoreline within 5 m: CUSP's own uncertainty), roof within 0.5 m of a LiDAR-measured value; published or county-model values (Miami Tower's 184.10 m roof part and 190.5 m top) bound the built height rather than fix it; crowns and signs may exceed the roof. A failure blocks the phase.

## 7. Game heights and ground

- Game sea level is y 0. The game's y for a NAVD88 value is `NAVD88 − MSL_NAVD88`, with `MSL_NAVD88` from NOAA's Virginia Key tide station datums (looked up in MI0; I believe it is within a few decimetres of zero, but that is from memory, so measure it). One constant in `shared/world/miami/frame.ts`.
- Land is mostly flat (Miami Beach and Brickell streets sit about 1–2.5 m NAVD88). Ground is a coarse heightfield (4 m step) only where it slopes: the beach (graded from the three coastal sections: dune line, about 103–134 m of sand, waterline), bridge approaches and the Brickell Key and river edges. Everything else is flat slabs per land polygon (cheap on the server).
- Hard quays along the Miami River and Brickell Key (river south-bank top ~1.08 m NAVD88; wall height and material are open in the packet: approximated and listed), sandy or riprap shores elsewhere per the orthophoto look.
- Seabed: the bay is shallow (about 2–4 m, from NOAA charts, approximated), the river and Government Cut deeper channels, the Atlantic shelf as today's offshore drop. Today's `seabedY`/`deepSeabedY` would make the whole Miami bay ~59 m deep (it is past the shelf), so Miami gets its own bank function (as `glades-bank.ts` and `cay-bank.ts` do) merged into the seabed lookup.

## 8. Engineering plan

### World frame and sea

- `shared/world/miami/frame.ts`: `MIAMI_ORIGIN`, `toWorld`, `toLocal`, `MSL_NAVD88`, the detail-area bounds.
- `water.ts`: `SEA_BOUNDS` grows by `MIAMI_SEA` and `MIAMI_CHANNEL`. `seaWalls()` is hand-written for two rectangles today; it becomes a general union-of-rectangles outline (with a test that no wall stands inside another rectangle). `AIRSPACE_MARGIN` stays tied to the walls (offshore.test).
- **Airspace:** aircraft are bounded by one box, `layout.bounds` = `landBounds(LANDS)` (`city.ts`, used by `stepAircraft` in `sim.ts`). With Miami added that box would cover x −3024..5000, z −3300..7045, much of it with no sea under it. MI1 replaces it with the sea's union of rectangles plus the margin. `offshore.test` takes the southernmost land and assumes two rectangles: update it with the general walls. Use east 5360 everywhere (no jog in the wall).
- **Whole-world bakes:** `bakeShoreField` (one 512-texel square over every non-outline land, `client/src/water/water.ts`, `shore.ts`) and `bakeMap` (all core non-outline lands on one canvas, `map-bake.ts`) would stretch over ~10 km and lose resolution or exceed phone canvas limits. Miami lands use outlines and their own tiles, excluded from both the way the Strip is.
- **Sea rendering is sized to `BAY_BOUNDS`:** the under-surface quad (`underwater.ts`), the far sea's reach (`skyline-plan.ts`; since the move the far sea box grows north in whole 900 m cells to cover the Miami sea, and Low draws only the cells in view) and the skyline planner's 2,600 m limit. MI1 extends them to the Miami sea without raising Low's counts (the far sea is cells; only cells in view draw).
- Miami's lands carry `Land.far` (the Strip's trap: without it `onFarIsland` misses them and city traffic and pedestrians spawn there).
- Audit every codec in `shared/net` for coordinates squeezed into narrow integers (positions are mostly float32; check the int16 fields such as the bounty cell `cx/cz`) so z up to 7,500 and x down to −3,600 round-trip; one round-trip test per codec touched.

### Lazy server zone (the memory risk)

Every room holds the whole world, Render's starter box is 512 MB with two rooms a process, and start-up already peaks near 370 MB. Thousands of extra static colliders and street graphs in every room, used or not, is the biggest risk in this plan. So:

- A `MiamiZone` owned by the `Room` (online-ready rule 1 and 2) builds Miami's colliders, street graph, NPCs and destruction tables **the first time a player comes within 1.5 km of the Miami sea**, and disposes all of it 60 s after the last player leaves. Until then the room carries only the static data tables (shared, loaded once).
- Measure with `pnpm perf:server` and the memory harness: idle room unchanged within noise; active zone cost recorded per phase in the epic. Rough guess before measuring: 5–15 MB of colliders for ~3,600 footprints (cuboids and convex parts); unverified.
- **The client's prediction world** builds the whole layout too (`new Simulation(layout, { deferIsles: true })` in `main.ts`): extend `deferIsles` / `buildIslesNear` (`physics.ts`) so Miami's colliders are built only near the local player and freed when they leave.
- Start-up warm-up (`server/src/warmup.ts`) does not activate the zone (keeps the start-up peak).
- If an active zone can't fit with two rooms in 512 MB, the fallback is a per-room cap (only one room per process may activate Miami at a time; others show it as backdrop) rather than raising any budget.

### Client streaming

- Miami's geometry, textures and props are a lazy chunk (dynamic import), loaded only within `MIAMI_RANGE` (about 2 km from the Miami detail areas), like `BASE_MODEL_RANGE` for the military base. **Medium's first download (15 MB, ~0.65 MB headroom) must not change.**
- Inside the zone: content per 64 m cell (`shared/world/cells.ts`), each cell's `dispose()` frees everything. Facades merged per material per block, windows in the facade shader, flora as cards, dressing instanced.
- Distance tiers for buildings: near (< 150 m Low / 300 m Medium) full kit facades; mid: the kit's far shell; far: one merged massing mesh per district with baked window texture; past the far plane, the Miami skyline proxy (below).
- **Skyline proxy from the main map:** the 70 towers as prisms with crowns (reuse `skyline-towers.ts` types and their night window lighting), drawn through `squeezePastFar()` and registered with `farLayers.add()` so it hides under water. Waldorf at 317 m is visible from spawn 4–5 km away: that's the point. Low spawn triangles stay under 800k: the proxy is budgeted against a matching cut.
- Repo traps that apply: no new real lights (neon and tower windows are emissive; `__game.lightKeyChanges` stays 0); at most 8 vertex buffers per mesh; one-off bakes inside `withSyncPipelines`; dropped clones call `releaseClone()`; heavy node builds deferred; nothing heavy near the origin on frame 1.

### Buildings: hand-built where you look, kit-built from real footprints elsewhere

- **Landmarks** (the 20 South Beach hotels, the nightlife venues, the Brickell/Downtown towers in the hero lists) are hand-written facade records: massing, setbacks, crowns, bays storey by storey, signs (parody text), colours, from their footprint and the packet's visual specs and photos. This follows the Deco District spec's method (below).
- **Everything else** is the real footprint at its real height, dressed by the kit by type and era (Deco low-rise, MiMo, 1950s–70s condo slab, modern glass tower, parking deck, house), seeded by id. Not "generated filler": real shapes, real heights, generic skins.
- **Towers:** a tower kit grown from `client/src/skyline-towers.ts` (13 Miami-like types with floor lighting and interior mapping) to street-level detail: podiums, balcony bands, fins, crowns, lobby glazing. Each hero tower overrides the generic type.
- **Construction stages:** a construction kit: exposed slab edges and columns, formwork, safety netting, hoist, work lights at night (emissive), and a tower crane model (CC0/CC BY source first; code-built only if none fits). Partial glazing by floor range.
- **Destruction:** Ocean Drive and Collins hotels, the clubs and Washington Avenue heroes destructible through **lazy destruction tables per district** (Deco spec D0; this plan's MI2). Towers and kit buildings solid (65k-chunk lesson from the Strip). If MI2 can't meet the `rebuilds.test` gate, heroes ship solid and switch on later.

### Names

- **Real:** streets, neighbourhoods, parks, beaches, bridges, causeways, rivers, islands and public buildings (Freedom Tower, Stephen P. Clark Center, Government Center).
- **Parody:** every hotel, club, restaurant, shop, developer brand and branded tower. The South Beach list is already decided in the Deco spec (the Clevelander is the Brooklyner, the Colony is the Coloni, the Breakwater is the Breakwaiter, and so on; carry the whole table over). The Deco table already uses "Wallsdorf Towers" for the small Waldorf Towers hotel on Ocean Drive, so Brickell's Waldorf Astoria needs a different parody. Branded towers (Four Seasons, Waldorf Astoria, Baccarat, Cipriani, Mercedes-Benz Places, Aston Martin, Paramount, SLS, W, E11EVEN, Okan, Brickell City Centre) get parody names chosen in their landmark ticket and listed in the landmark table; the owner can veto any at review.
- Code identifiers use `miami` (a place, not the game's name): `shared/world/miami/`, `client/src/miami/`, `tools/miami/`.

### Reuse (owner: "reuse assets where it makes sense")

Palms, cars, traffic, pedestrians (Rocketbox), beach loungers and umbrellas, lifeguard-stand logic, café furniture (Caffè Lanterna), Beach Club party system, Club Lucero interiors and drinks, the drawbridge system (Brickell Avenue bridge), the Isla highway viaduct and ramps code (MacArthur, I-395), marine growth on piles and seawalls, the beach swash/wrack shader, Strip pools (`SWIM_POOLS`), `signs.ts` canvas text for neon, skyline tower types, the existing stucco/glass/concrete material sets. New assets source-first (ambientCG / Poly Haven CC0, then CC BY Sketchfab), each in `CREDITS.md` with `pnpm assets:credits`. No Megascans or Fab. No stylised low-poly packs.

## 8b. Island research received

The [island supplement](miami-recreation/data/islands/README.md) supplies terrain, building, crossing and landmark controls for the areas previously waiting on research. The next step for the affected phases is an MI0-style intake. Apply section 5's shipping-source rules, compare existing placements with the research controls, and record unresolved differences before adding detail. The phase reviews and the playable pilot boundaries in this spec still apply.

| Area | Checks for intake |
| --- | --- |
| Venetian Islands | Match the six islands and their crossings. Keep the low fixed spans and the two drawbridge profiles distinct. |
| Fisher Island | Preserve the ferry gap and the two main marina openings. Check building massing against the dated roof and footprint evidence. |
| PortMiami | Keep the cruise quay, cargo wharves, bridge decks and tunnel distinct. Check recent terminal and construction sites against dated evidence. |
| Star, Palm, Hibiscus and Watson | Match the separate access routes, low relief, waterfront form and public landmarks. |
| Virginia Key and Key Biscayne | Use the terrain, bridge and landmark controls where they overlap the current phase scope. Treat the wider data coverage as reference for future scope decisions. |
| Any area outside the research coverage | Keep the existing placeholder treatment until there are source controls for that area. |

This applies to the relevant parts of MI3, MI4, MI10 and MI11. Check the pinned research and current phase scope before replacing any placeholder. Keep county data a cross-check and preserve the owner review gates.

## 9. What this supersedes

- **The Deco District slice of the Isla Larga barrier island** (docs/PLAN.md "Slice 3, the Deco District", issue #1170, PRs #1171/#1172/#1175): its **location and its "what gets cut" compression** are superseded: real South Beach is built here at 1:1, nothing cut or reordered. **Everything else in it carries over** and is the spec for MI2 and MI5–MI7 and MI13–MI14: the iconic-building list and parody names, the Deco kit pieces, neon rules, the nightlife table and the four enterable clubs, drunk people, the instanced crowd tier, anchored crowds, lazy destruction (D0), and the owner's decisions of 2026-12-10 (Night lobby choice at 22:00, destructible heroes, crowd tier, real street names, parody building names, every recognisable building at true size).
- **The gap on Isla Larga** between the town (z −150) and the Strip (z −1050) that the Deco slice was to fill: left as is for now; filling it (e.g. a generic mid-beach district) is a separate owner decision.
- **#1184 (rename the Strip's streets to Collins Ave and Pine Tree Dr):** recommend closing it. With the real Collins Avenue in Miami, a second one on Isla Larga would confuse the map.
- **#1169 (Strip towers rework):** unaffected.
- **The distant skyline thread** (PR #1188 merged; "real Brickell from OSM" for the Westshore backdrop in progress): real Brickell now lives in Miami. The Westshore backdrop should stay generic Miami-*like* towers and not reproduce named real towers, so the same tower doesn't stand in two places.
- **The miami-map-data brief** (`/mnt/project-files/miami-map-data-brief.md`): the packet delivered most of it; the remaining asks (OSM-clean footprints, heights) are MI0.

## 10. Phases

One agent per phase, one PR per phase (landmark phases fan out further, see Process). Each phase lists its `?at=` places: add them to `PLACES` in `shared/world/places.ts` in the phase that makes them worth visiting.

| Phase | What | Places | Gate |
| --- | --- | --- | --- |
| **MI0** Data pipeline and provenance | `tools/miami/`: Overture/OSM footprints, streets and parks for both areas; CUSP shoreline; LiDAR roof heights per footprint (COPC range reads); landmark table from the packet CSVs; `assets/miami/` output with provenance; `docs/miami/approximations.md`; county cross-check report (local only); spot-check tests. No game change. | none | Spot checks pass on clean data; OSM-vs-county footprint match reported |
| **MI1** World frame, sea and lazy zone | `frame.ts`; sea rectangles and general `seaWalls()`; airspace; backdrop edges (Mid-Beach, Little Havana, Edgewater); codec audit; server `MiamiZone` (activate/dispose, memory harness); client lazy chunk and `MIAMI_RANGE`; empty land slabs to stand on. | `?at=miami` | Idle-room memory and tick unchanged; zone frees everything (test) |
| **MI2** Lazy destruction per district | Deco spec D0: destruction tables built on first approach or hit, freed when empty, chunk ids per district. Benefits the Strip (#1169) too. Can run in parallel with MI3. | none | `rebuilds.test` gate unchanged; same chunks either way |
| **MI3** Geography and blockout pilot | Land from CUSP, beach grade, dunes, quays, river, Brickell Key, Watson Island; seabed; streets and sidewalks driveable; Lummus Park lawn and Beachwalk; **every building as plain solid massing at its height**; map tile, POIs. Spot checks in game; the four comparison views. | `ocean-drive`, `lummus-park`, `miami-river`, `brickell-key`, `bay-skyline`, `brickell-ave`, `south-beach` | **Owner review 1: scale and placement** before anything is dressed |
| **MI4** Crossings | MacArthur (paired high carriageways from the LiDAR profile, 752/748 m structures, repeated thin piers, lamps), South Miami Avenue pair, Brickell Avenue drawbridge (drawbridge system), Brickell Key Drive bridge, Venetian and Rickenbacker stubs, I-395/I-95 viaducts as solid scenery at the edge. | `macarthur` | Decks within 0.3 m of LiDAR samples |
| **MI5** Deco kit and four hero hotels | New Deco kit pieces and materials (Deco spec list); the Brooklyner (Clevelander), the Breakwaiter (Breakwater), the Coloni (Colony), the Cardoza (Cardozo): one subagent each. This changes the Deco spec's first four (it had Casa Casualina, now in MI6, instead of the Brooklyner) because the brief's scale spot checks are the Clevelander and the Breakwater; it keeps a fin hotel, a neon canopy hotel and a Streamline curve. | `brooklyner`, `breakwaiter` | **Owner review 2** |
| **MI6** Ocean Drive and Collins Avenue | The rest of the Deco spec's iconic list (Ocean Drive buildings 1–21, the Collins hotels from the Tiffeny to the Rally) plus any packet landmark it lacks (Kent, Essex House...): one subagent per landmark. Ocean Drive nightlife fronts (Mangle's, the Palais). | `delano`, `ocean-drive-night` (with `&time=22`) | Every landmark in real order (test) |
| **MI7** South Beach fabric | Kit facades on every other footprint; the Deco spec's Washington Avenue heroes (the Wolfsonia, the diner, post office...); Washington Avenue, Española Way (pedestrian), Lincoln Road, Flamingo Park, Lummus palms, cafés, lifeguard towers (our own designs), neon, parking. | `espanola-way`, `lincoln-road`, `washington-ave` | Low under 800k / 270 draws at the new perf positions |
| **MI8** Tower kit and hero towers | Tower kit to street detail; Miami Tower (setback tiers, programmable night lighting), Southeast Financial Center, Four Seasons, Panorama, Brickell City Centre (three shafts, low retail ribbon, canopy), Icon Brickell trio: one subagent each. | `miami-tower`, `brickell-city-centre` | **Owner review 3** |
| **MI9** Skyline stages | Waldorf Astoria (nine offset reflective cubes, finished cap), Cipriani (cascading glass, stepped crown), Baccarat (curved river-mouth shaft on low podium) **completed**; Okan (late stage, open upper slabs, crane, no tulip crown), 1428 Brickell (October 2026 stage, two outboard cranes, east vs west faces), Mercedes-Benz Places (crane site, partial orthogonal volumes) **under construction**. One subagent each. | `crane-sites` | A view showing all three crane sites with cranes and open floors |
| **MI10** Brickell and Downtown fabric | Remaining towers ≥150 m (generic-plus-override), all other footprints, Riverwalk and quays, Brickell Key, Bayfront Park, Freedom Tower, Metromover and Metrorail guideways and stations as static structures. | `downtown`, `freedom-tower` | Low budgets at Brickell street positions |
| **MI11** Horizon | Miami skyline proxy seen from the main map; backdrop lands and PortMiami, Fisher, Virginia Key, cruise ships; the main map's proxy seen from Miami; night skyline. | `bay-night` | Spawn Low triangles unchanged within the matching cut |
| **MI12** Getting there and city life | Lobby "Start in Miami"; respawn in Miami for players who die there; ferries (both ways, phone button); traffic, pedestrians (island rule: walkers within 450 m of a player), police, parked cars, marinas and boats inside the zone. | `miami-ferry` | Tick within the 2 ms gate with the zone active |
| **MI13** Nightlife and crowds | Deco spec D5: the four enterable clubs, the Brooklyner pool deck party, café seating, drunk people, the instanced crowd tier, anchored crowds. | `club-m3` (parody name), `brooklyner-pool` | Crowd tier within Low draws |
| **MI14** Beach life, destruction on, polish | Deco spec D6: volleyball, muscle beach, sunbathers, banner plane; destructible heroes switched on (needs MI2); every Miami perf position in the perf check; a realism pass hunting ugliness. | | Full suite green |
| **MI15** North extension (after the south part) | Data and land from the data edge (packet-local z −2200) north to the Collins Canal and about 24th Street, then on through Mid-Beach to about 47th Street: the Convention Center, the Holocaust Memorial, the Botanical Garden, Collins Park and the Bass Museum, the Collins Avenue hotels from the Shore Club to the 1 Hotel. Plan: [docs/miami/NORTH.md](miami/NORTH.md). | `convention-center`, `collins-park`, `collins-canal` | **Owner review N** (#1591), then sign-off (#1604) |
| **MI15b** North extension, mainland (after the south part) | The mainland from the data edge north through Edgewater, Midtown and Wynwood to NE/NW 36th Street (about 2,350 footprints), then the Design District to about NE 42nd Street. Since the move north of the map there is nothing to trim or remove; streaming per tile is proven first. Plan: [docs/miami/NORTH.md](miami/NORTH.md) part B. | `wynwood`, `wynwood-walls`, `edgewater`, `midtown` | **Owner review M** (#1614), then sign-off (#1634) |

**MI1 as built (2026-12-11, PR on branch `miami-world-frame`):** differences from the row above, for later phases.
- **Backdrop edges (Mid-Beach, Little Havana, Edgewater) moved to MI11**, with the rest of the horizon. MI1 has only the placeholder slabs (South Beach, South Pointe, Downtown, Brickell), `zone: 'miami'`, in `shared/world/miami/lands.ts`.
- **Zone reach is measured to Miami's land, not its sea** (`miamiDistance`): the airport island is within 1.5 km of the sea's north wall, so a sea-box distance kept the zone awake from the airport.
- **Lands with a `zone` are skipped by everything city-wide** (`ground-zones.ts` filters, core streets, map bake and labels, grass tufts): `ROOM_LANDS` appends them and a test checks every city-derived output is unchanged. Physics builds them only through `buildZone`/`freeZone`; the server's `MiamiZone` (owned by `Room`) wakes within `MIAMI_ZONE_REACH` of a player or their vehicle and sleeps after `MIAMI_ZONE_LINGER`; the client's prediction world does the same round the local player.
- **Far sea:** Medium and High extend the planned far sea south and east; Low draws its far sea past Miami only inside the lazy `miami-view` chunk (`apronCells`), so Low's city counts are unchanged.
- **Bay bed:** `shared/world/miami/bank.ts` gives Biscayne Bay's 3 m flats, the Atlantic shelf and the fall into the channel (approximate depths, `docs/miami/approximations.md`).
- **Not yet:** map tile (MI3), respawn in Miami (MI12), lobby choice (MI12). `?at=miami` drops you on the placeholder at Ocean Drive and 5th.
- Measured (`pnpm --filter @game/server perf:miami`): idle-room heap +0.1 to 0.3 MB with Miami's lands, tick unchanged within noise; the awake zone is 51 colliders and frees them all.

**MI3 as built (2026-12-11, branch `miami-blockout`, review fixes on `miami-blockout-fixes`):** differences from the row above, for later phases.
- **Land is the CUSP coast** (`shared/world/miami/coast-data.ts`, from `tools/miami/py/coast.py`): 30 flat lands at street level with a seawall on every edge facing water, the Atlantic beach as sand sloping into the sea from CUSP's waterline, the river and Wagner Creek as water between the mainland's three pieces. **Not built:** beach grade and dunes, quays, the Beachwalk, river banks below street level; the bay's islands (Watson included) are bare paving slabs, their buildings left out until their research arrives. Details in `docs/miami/approximations.md` (Phase notes).
- **Blockout** (`blockout-data.ts`, from `tools/miami/py/blockout.py`): 7,837 buildings as flat-roofed prisms at their roof heights (landmarks at their LiDAR roof window), Overture streets as flat ribbons at class-default widths, OSM parks and beaches as lawn and sand. Streets are drawn, not raised: the ground collider is each land's flat polygon. Every building is solid (`blockout-physics.ts`: a few triangle meshes a tile).
- **Lazy, measured to the real coast:** `miamiDistance` measures to the coast (a land's box took in kilometres of bay: Downtown's corner was 1,978 m from the spawn, the coast is 2,067 m); `MIAMI_RANGE` is 1,800 m and `MIAMI_RANGE_SLACK` 200 m, and a test keeps the spawn and every perf view outside both them and the zone's reach. The coast's rings stay out of the client's first download: until they load (`client/src/miami/coast.ts`, within `MIAMI_RANGE + MIAMI_RANGE_SLACK` or when a map first shows Miami), each land is its 8-sided hull (`coast-lands.ts`), which never reads further than the coast. The server provides the rings in `Room`'s constructor. The blockout's data loads on the server at the zone's first wake (one decode per process) and on the client within `MIAMI_RANGE`.
- **Spread over ticks and frames:** the server's zone wakes with nothing built and makes its ground, seawalls and buildings a fixed share a tick, nearest the players first, at once within 40 m (`server/src/miami-zone.ts`); a place link builds 160 m round its spot before the player is placed (`Room.prepareStart`). The client's view builds its ground, bay bed, blockout and far proxy about 3 ms a frame, and its prediction world 80 colliders and 600 building triangles a frame; a player in the zone before its colliders are in stands still (`miamiHold`).
- **Map:** Miami has its own 2,048 px map image, baked the first time a map shows Miami, its streets drawn once the blockout loads; real-name places on it (`mapPois`).
- **Seabed:** dredged channels in `bank.ts` (the Miami River ~6 m, Brickell Key's channel 5 m, the Main Channel and Government Cut 13 m), approximate.
- **Places:** `ocean-drive`, `lummus-park`, `south-beach`, `miami-river`, `brickell-key`, `brickell-ave`, `bay-skyline`, `bay`.
- Measured (`pnpm --filter @game/server perf:miami`, this machine): the wake tick ~4 ms, a place link's start 6-8 ms, the fill's ticks ~1.2 ms mean and 3.0-4.9 ms p99 over ~540 ticks (the room alone: p99 1-1.4 ms); heap after a room is built 90.5 MB (90.0 before MI3, 92.2 with the blockout data loaded at boot). The client's eager JavaScript is 1,316 KB brotli (1,309 KB before MI3): code, not data.

**MI4 as built (2026-12-11, rebuilt by #1570 on branch `miami-crossings-on-fill`, replacing PR #1550):** the crossings are data, not code.
- **Pipeline:** `tools/miami/py/crossings.py` reads `crossings-manifest.json` (which OSM streets make each carriageway, end points, lanes, span lengths, bascules) and writes `assets/miami/crossings.json`: 16 carriageways for MacArthur (both), Venetian Way, Brickell Avenue Bridge, South Miami Avenue Bridge (both), Brickell Key Bridge (both), the Rickenbacker stub (both, to the south wall), Port Boulevard (both), I-395 (both) and I-95 (both, to the north wall). Plan from OpenStreetMap (Overture), deck heights from NOAA 2021 LiDAR class 17 (bridge deck) and class 2 (fill and approaches) every 5 m, output every 10 m. Every profile row carries a source code (D deck LiDAR, G ground LiDAR, I interpolated, E estimated, A approach data). Both files are packet-local (#1644); the bake places them through the frame, so a Miami move re-runs it and touches neither.
- **Baked game heights (#1570):** `crossings_bake.py` (run by `crossings.py`, or alone) cuts each carriageway into `bridge`/`fill`/`land` sections against the CUSP lands, moves twin carriageways apart until they meet barrier to barrier, writes the game road where it leaves the measured deck (eased down to MI3's flat street on land, end ramps, one LiDAR pit removed, every profile laid on vertical curves, joined ends at one height), and finds the seawall edges each landing crosses. It writes `shared/world/miami/crossings-data.ts` (subpath `@game/shared/miami-crossings`, about 136 KB, lazy on the client). Client and server read the same numbers, so deck heights match in any load order.
- **Seawall gaps:** low decks open the seawall where they land; high decks keep the parapet but drop the 20 m vehicle rail under them (`COAST_LANDINGS`, `Land.seawallGaps`).
- **Checked against the packet:** 731 deck controls from the packet's three bridge-deck CSVs (7bc65fb, a8a17c91, handoff-2 at 03aca5e0) match within 0.22 m (worst MacArthur WB); the game road stays within 0.3 m of every control away from the end ramps. Only `s` and the NAVD88 height of each control are kept; no county x/z ships.
- **Not measured:** I-395 had no deck in the 2021 LiDAR (reconstruction), so its decks are estimated at 7.5 m clearance (code E); South Miami Avenue NB, I-395 and I-95 have no packet controls. Widths are LiDAR barrier-to-barrier where readable, else lanes × 3.66 m + shoulders (MacArthur WB 13.1 m by override). Drawbridges don't open.
- **Physics:** `Physics.openZone('miami', crossings)` swaps in a viaduct index with the decks and queues crossing pieces (48 m bins: deck and barrier pieces, pier boxes, and fill and embankment walls) that `fillZone` builds nearest first within the tick budget, like MI3's buildings; `freeZone` restores the core index. The decoded data, viaducts, boxes and pieces are cached once per process.
- **Client** `client/src/miami/crossings-*.ts`: decks, barriers, piers, fill slopes and retaining walls merged per material per 1200 m cell, lane paint, cobra-head lamps every 55 m (glow at night), static closed bascule leaves and tender houses, built a carriageway per frame inside the lazy Miami view.
- **Measured** (`perf:miami`, dev box): wake tick 4.3 ms; fill 539 ticks, p99 4.46 ms (MI3 alone 4.25 ms); awake zone 9,542 colliders (MI3 alone 5,112); heap about +3.5 MB per process for the cached crossings, nothing extra per room. Drive test (`crossings.test.ts`): a Cheetah at 30 m/s drives every open carriageway end to end on the server simulation.
- **Links:** `?at=macarthur`, `?at=venetian`, `?at=brickell-bridge`, `?at=rickenbacker`.

**Island research intake** for the affected phases is tracked in section 8b. Use the existing placeholders until the applicable clean-source data has been checked against the supplement.

**MI2 as built (2026-12-11, PR on branch `miami-lazy-destruction`):** lazy destruction districts, engine only (no Miami building is destructible until MI14 switches the heroes on).
- **A district is a tag on a footprint** (`Footprint.district`). `Destruction` builds the core city's chunks as before (its ids, indices and `rebuilds.test`'s open-time gate unchanged) and a district's only on `wake`: a player within `DISTRICT_REACH` (400 m) of its buildings (server `districts.ts`, owned by `Room`; the client's prediction world the same round its player or camera), or the first time a blast, a car or a server message reaches into it (`near`, `apply`, `setTopple`, `ensureBuilding`). It is freed `DISTRICT_LINGER` (60 s) after the last player leaves, once its damage is stood up (`Rebuilds.restoreDistrict`: a Rebuild event to everyone, like any rebuild; it waits while a car or person stands in a ruin or a building burns). The client drops a whole one `DISTRICT_SLACK` further out; a damaged one stays until the server's rebuild.
- **Ids per district:** chunk id `slot << 16 | local`, building index `slot << 10 | local` (core is slot 0, so its ids are as they were). A district named after one of Miami's canonical districts takes that district's slot from the grid (`MIAMI_DISTRICT_SLOTS` in `shared/world/miami/grid.ts`: south-beach 1, brickell 2, downtown 3, islands 4, crossings 5, checked against `tiles/index.json` and the decoded blockout by tests); any other name takes the next free slot above those, in layout order. Wire: snapshot chunk ids and Rebuild and Topple building indices are uint32 (protocol 143, F6). Up to 63 districts of 65,536 chunks and 1,024 buildings each.
- **Same chunks either way:** `new Destruction(layout, { eager: true })` builds every district up front; `lazy-districts.test.ts` checks the chunks, fixtures and ids match whatever the build order, and that freeing and building again gives the same table.
- **Collision:** `Sim.wakeDistrict` / `freeDistrict` add and take out every collider (chunks, furniture, balconies, car blocks, rubble, mounds, debris fields: `PhysicsWorld.removeBuilding`); the room's collider count returns exactly to where it was.
- **Client:** a district's buildings are drawn whole in the kit city until its table is built here, then their cells are rebuilt with the cut walk-in skin (rooms, debris, mounds, panes going with their walls), and whole again once freed. The kit's shell worker builds its own copy of a district on its first request.
- **Not in districts yet (core only):** building fire (fire cells), shot-out window holes you can climb through, venue props and signs. MI14 extends them with the heroes.
- **Miami's districts live with the Miami zone (F6 #1574):** a district with a canonical Miami name is built and freed by `MiamiZone` (`miami-zone.ts`, with a `Districts` of its own), only while the zone is awake. Asleep, a blast into it builds nothing (`Destruction.districtOpen`), and when the zone goes to sleep every one of them is stood up (a Rebuild event) and freed. The room's own `Districts` keeps the districts with other names.
- **Test block:** `MIAMI_TEST_BLOCK=1` on the server and `VITE_MIAMI_TEST_BLOCK=1` for the client (local only, never shipped) put eight of Isla Larga town's walk-ins (one a tower) on open ground in Flamingo Park (placed in packet-local metres through `miamiToWorld`, clear of MI3's massing) in one district, the canonical `south-beach` their tile belongs to (`shared/world/miami/test-block.ts`; until F6 they were two districts with names of their own); `?at=miami-test-block` starts beside it.
- Measured (`pnpm --filter @game/server perf:districts`, the test block's 1,463 chunks): building a district cost 9 to 35 ms on the tick it happens (warm 9 to 18) while the block was two districts; as one district of 1,463 chunks it is 65 ms cold and 28 ms warm (2026-12-11; the block is local testing only). About 1 KB of heap and 1.6 colliders a chunk, all freed (repeated build and free cycles hold flat). Rough guess, unverified until MI5: 50 heroes at about 400 chunks each would be about 20 MB of heap and 32k colliders while their districts are built, nothing while nobody is there.

Order: MI0 → MI1 → MI3 (MI2 alongside) → owner review 1 → MI4 and MI5 → review 2 → MI6, MI7, MI8 → review 3 → MI9, MI10 → MI11, MI12 → MI13, MI14 → MI15 (north extension, once the owner says go). This follows the brief's priority: the Ocean Drive–Lummus–beach sequence, river mouth and Brickell Key, crossings and the bay skyline come first (MI3 blockout shows all of them at true scale), then the detail.

**Superseded order (2026-12-11):** after the pre-Phase-4 audit, the build order is [docs/miami/ROADMAP.md](miami/ROADMAP.md) (roadmap v3). Ten foundation tickets (#1569 to #1578, rules in [docs/miami/ARCHITECTURE.md](miami/ARCHITECTURE.md)) now sit between MI3 and the content phases, and the Codex 5a/5b/5c waits are split into hard and soft there.

## 11. Process every phase follows

- **Branch and PR:** descriptive branch names (`miami-data-pipeline`, `miami-blockout`, `miami-crossings`...). PR body with the attribution header. **Not merged without the owner's word.** Label `full-ci` when the phase touches netcode, a perf spec or the tick's hot path.
- **One subagent per landmark or ticket** (fresh context each, so quality doesn't drop). The phase agent integrates and checks.
- **First landmarks to the owner for review** (reviews 1–3 above) before the rest of the phase's kind is built.
- **Screenshots in the real game** are required before calling anything done: Low and Medium, day and `&time=22` night, saved to `/mnt/project-files/miami-island/<phase>/`. Unit tests alone don't count. Hunt for and fix ugliness without being asked. Cloud headless browsers only, never the owner's computer.
- **Comparison views** for every hero: the in-game view beside the reference photo (linked, not committed), from the same spot as the photo where possible.
- **A link per feature:** every report includes `https://goytheftauto.live/?at=<place>` (works once merged; until then the local URL with the same flag).
- **WIP pushed about every 30 minutes**; a **handoff comment on the phase issue** at each milestone (what's done, what's next, traps found, how to resume) so a fresh agent can pick it up from the issue alone.
- **Budgets are never raised.** Lazy-load and compress instead. Every phase measures: Low triangles and draws at its new perf positions, Medium first download, server tick and memory with the zone active and idle.
- **Report shape** at the end of each phase: what was built, what was checked (spot checks, budgets, screenshots), what was approximated (and the approximations register updated).
- **Reuse before you build** (owner, 2026-12-11). Don't build a new asset for a low-value variant. Where things differ mainly in size or colour (palms of different heights, lifeguard stands that differ mostly in paint, lamps, benches, boats, canopies), place one existing model and vary it per instance by scale, tint and rotation. Build a new model only where its shape is what makes the place recognisable (a hero hotel, a landmark tower, a signature bridge), and say in the PR why scaling or recolouring an existing one wasn't enough.
- **Subagents where they make sense** (owner, 2026-12-10). The phase agent is the integrator: it owns the branch, the shared data files and the final checks, and hands narrow, independent jobs to fresh subagents with a written brief (goal, files to read, this spec's section, what's already ruled out, what to return). Where to use them:
  - **MI0:** three in parallel: (a) Overture/OSM footprints, streets and parks; (b) the LiDAR height pass; (c) the landmark table and approximations register from the packet CSVs. The integrator joins them and runs the spot checks.
  - **MI3:** one per detail area (South Beach, Brickell/Downtown) for land, streets and blockout, after MI1's frame exists; the integrator does the shared sea, map and places.
  - **MI5, MI6, MI8, MI9:** one per landmark (each writes only its own facade record and its screenshots), at most 3 or 4 at a time so the integrator can check each against its photo.
  - **MI7, MI10:** one per district block group (for example Ocean Drive to Collins, Washington to Drexel, West Avenue; Brickell Avenue, the river, Downtown core).
  - **Every phase:** one fresh **review subagent** before asking the owner, given the code and screenshots but not the author's conclusions, to catch what the author is anchored on.
  - Don't use them for: small edits, anything that touches the same file as another running subagent, or a check the integrator can run in a couple of commands.
- **Tests** per phase: Vitest for shared data (spot checks, landmark order, footprints match their source within 0.5 m and are never scaled, appearance/status separation, roads reachable, every street end valid), server tests for the zone lifecycle and room construction gate, Playwright for anything synced (ferry, zone activation with two clients).

## 12. Risks

1. **Server memory** (section 8). Mitigation: lazy zone; fallback one active zone per process.
2. **Client frame time and draws in Brickell.** Hundreds of towers in view from the bay. Mitigation: per-district merged far massing, shader windows, strict distance tiers; Low may show fewer far towers as massing only. Honest ceiling: Low will not show every Brickell balcony from the bay.
3. **LiDAR height pipeline effort.** ~3,600 footprints over a few dozen COPC tiles. Mitigation: range reads of coarse octree levels; fall back to OSM/published/estimates, all flagged. If it stalls, MI3 can start from OSM heights and estimates and MI0's LiDAR pass lands later.
4. **Overture/OSM coverage gaps** for new towers (shafts missing or merged into podiums). Mitigation: shaft centres from LiDAR roof samples and CVU points; listed in the register.
5. **Destruction gate** (section 8). Mitigation: MI2 first; heroes solid if it doesn't fit.
6. **Scope.** This is bigger than the current world. The phases are sized so the pilot (MI0, MI1, MI3) gives a true-scale, walkable Miami for the first review, and each later phase stands on its own.
7. **Trademarks.** Parody names for all brands; real names only for public places. Not legal advice.

## 13. Owner decisions (defaults chosen; say if you want any changed)

1. **Location:** ~~south, Ocean Drive and 5th at world (4500, 4100)~~. Changed by the owner on 2026-12-11: **north of the original map**, Ocean Drive and 5th at world (4500, −8188), about 3.8 km of sea from North Point, so Miami can keep growing north.
2. **Travel:** no road link; lobby spawn choice, ferries (fast travel), and boats or aircraft. *(Alternative: a long causeway later.)*
3. **Isla Larga's Deco gap:** leave it; decide later what fills it. Close #1184.
4. **Names:** real public names, parody brands (Deco spec table carried over).
5. **Shipping data:** Overture/OSM footprints and streets + NOAA LiDAR heights and CUSP shoreline; county data only as an offline cross-check unless the county grants permission.
6. **Destruction:** Ocean Drive/Collins hotels, clubs and Washington heroes destructible (after MI2); towers and fabric solid.
7. **The packet stays on its pinned commit**, not merged into main.
8. **Merges:** Miami build PRs wait for the owner; docs merge on CI with `[skip render]`.

## 14. Issues

Epic #1207. Phases: MI0 #1192, MI1 #1193, MI2 #1194, MI3 #1195, MI4 #1196, MI5 #1197, MI6 #1198, MI7 #1199, MI8 #1200, MI9 #1201, MI10 #1202, MI11 #1203, MI12 #1204, MI13 #1205, MI14 #1206, MI15a #1583 (north extension, Beach: tickets #1584 to #1604), MI15b #1606 (mainland to Wynwood: #1607 to #1634; plan [docs/miami/NORTH.md](miami/NORTH.md)). Handoff comments go on the phase issue.

Ticket map v2 (2026-12-11): the phases split into about 340 agent-sized tickets (one landmark, fabric tile, crossing, island or system slice each), listed on epic #1207. Every ticket body has Goal, Scope, Inputs, Requirements covered, Acceptance criteria, Visual checks, Performance limits, Network and protocol, Dependencies and Definition of done. **`docs/miami/requirements-matrix.md`** maps every requirement in this spec, the research packet, handoff 2 and the landmark table (948 rows, plus 26 NORTH rows for MI15 added 2026-12-11) to the tickets that deliver it; a requirement with no ticket is a bug in the plan. When a ticket changes what it delivers, update the matrix in the same docs PR.
