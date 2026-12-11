# Handoff: island gaps (seawalls, marinas, PortMiami, bridges, building heights)

**Starter prompt (paste this to Codex):** You are the research agent for the Miami recreation of a browser game. Read only this file. Make a branch `codex/miami-specs-islands` from `main` of BigOleHealz/Video-Game. You do research only: tables, notes and the scripts that make them, no game code. Write only inside `docs/miami-recreation/handoff-islands/`. Fan out one subagent per task group A to E below, each writing its own subfolder, then merge their results and finish with `docs/miami-recreation/handoff-islands/REPORT.md`. Do not ask for photos that probably do not exist, and do not guess: a number you cannot source is `unmeasured` or `not published`, with what you tried.

## Why
The game builds the real islands off Miami Beach and Brickell (Venetians, Star/Palm/Hibiscus, Fisher, Brickell Key, Watson, Virginia Key, PortMiami/Dodge) at 1:1 from open data. Your earlier passes (handoffs 4 to 7) already landed: bathymetry, seawall crests (about 54% of hard-wall length has a crest, estimates included; 30% measured), bridge spans, port geometry, marinas. What is still missing is below. Everything is for **buildable numbers**: heights, crests, floor counts, clearances, slip counts. Our current values and fallbacks are in the repo at `assets/miami/water/*.json`, `assets/miami/civic.json`, `assets/miami/buildings.json` (read them to avoid repeating work; do not edit them). Your earlier outputs live on branches `codex/miami-specs-6c` / `-7c` / `-7a` / `-7b` (read-only; fetch if you want the method scripts).

## Rules (restated, binding)
- Research only. No game code, no changes outside `docs/miami-recreation/handoff-islands/`. Branch `codex/miami-specs-islands` from `main`. Do not push to main, open no PR unless asked.
- **No overwrites.** Never edit or delete an existing file anywhere. New files only; if a table supersedes an older one use a `-v5` style suffix and say so in the first line of REPORT.md. Deliver **new rows only** in files marked `delta`, or a complete replacement file that says so in its first line.
- **Sources:** open data only: NOAA (2021 LiDAR, CUSP, charts), USGS, USACE (eHydro, NCF), FHWA National Bridge Inventory, FDOT and GMX public documents, FAA public filings, FEMA, City/Port press releases and public meeting documents, OpenStreetMap, Overture, Wikipedia/Wikimedia Commons. **No Miami-Dade County GIS layers, no Google data (Maps, Earth, Street View, imagery), no paywalled or login-gated sources, no LinkedIn.**
- **Photos:** only CC0, CC BY, CC BY-SA or public-domain images may be saved or committed, with author, licence, URL and date. Everything else is link-only (URL plus a one-line description of what it shows), never downloaded into the repo. Photos are optional here: do not hunt for them.
- **Verify every URL** you cite by actually fetching it (record HTTP status and date). If the cloud proxy blocks a host, say so in REPORT.md and use another public source; never present an unverified URL as verified.
- Every row: value, unit, datum (NAVD88 metres, state it), uncertainty, method, source URL, retrieval date, licence. Heights in the same frame as before: **packet-local metres** (Ocean Drive and 5th St = (0,0), x east, z south, UTM 17N minus (587042.398, 2851015.762)). Convert with the existing packet scripts; say which.
- Finish with `REPORT.md`: what was found per task, what was not found and what you tried, a coverage table (rows delivered vs asked), the list of new files, and any rule you could not follow.

## Task groups (priority order; each is one subagent)

### A. Seawall crest elevations on the open reaches (highest value)
10,914 m of hard wall still has no crest; the game falls back to a local rule. By open length: Venetian Islands 5,625 m, South Beach bay side 1,896 m, Brickell Key about 991 m (includes the existing cap that the USACE permit SAJ-2025-03081 shows; give the **as-built** cap, not the proposed +1.829 m), Miami River and Brickell Bay Drive about 1,200 m and 945 m, Star/Palm/Hibiscus shores (60 to 77% unrecorded), Monument Island. Also:
1. Measure the cap as a step in the NOAA 2021 LiDAR (class 2/6 returns) along the wall line, or read it from a published as-built, permit drawing or city capital-project document (cite by value). Report per reach: crest NAVD88, allowance, method. Unmeasurable reach = `unmeasured`.
2. The Miami River south-bank 1.081 m quay-top control exists only in `handoff-2/ground/seawalls.geojson`: re-derive it into a delta table.
3. LiDAR crest strips for Terminal Island walls, Fisher Island's 440 m of riprap, the Virginia Key causeway fill and Hobie Beach.
4. FDEP R-monument dune profile survey lines for the South Beach and Fisher beaches, if the data is public.
Commit the scripts in `A/method/` with a README that re-runs them end to end.

### B. Marinas and boats
Slip counts and finger/pier lengths (official operator page, FAA 5010, or OSM; cite): Fisher Island both marinas (main and Vanderbilt), Miami Yacht Club, Outboard Club, X44, Rickenbacker Marina (slips, boat ramp lanes, dry storage), Sea Isle Marina (we have 152 vs 185: resolve with the newest source), Sunset Harbour. Positions for those with none. As-built crest of Fisher Island's Resident Marina. Fisher Island ferry vessel length, beam and capacity (operator or USCG documentation). Marine Stadium roof height above ground (NPS National Register record or a published engineering report). Skip Maule Lake, Hurricane Cove, River Cove and River Landing (outside the built area).

### C. PortMiami and Dodge Island
Priority order:
1. **Terminal G:** floors, garage levels, enclosure status and top height as of December 2026 or the most recent dated source (FAA obstruction evaluation filings, port or contractor releases, Miami-Dade commission documents). Known: steel erection by April 2026, steel in place in July, target operational 2027-12-01.
2. Berth 8 and 9 crest NAVD88 and the datum of the drawing (berth 10 is out of scope); as-built caps for berths 4 to 6.
3. USACE channel footprints and controlling depths for Government Cut and the turning basins (eHydro or the National Channel Framework; the earlier NCF fetch failed on the URL, find a working public endpoint and record it).
4. Container yard: block count or row polygons if an operator or port document gives them; rubber-tyred gantry count; which of the 13 gantry crane ids sit at which berth (10 coordinate joins are missing).
5. Tunnel portal opening-header underside height.
6. Cruise vessel air drafts for the 6 representative ships still without a published value (operator or class sheet).
7. Garage AA height: we have 10 m (estimate) vs 31 m (published): confirm and cite.

### D. Bridges
1. **I-395 (Signature Bridge) as-built vertical clearance** over the FEC railway, local streets and the Metromover/Metrorail corridors, structure ids, and soffit in NAVD88 if an as-built, FDOT or GMX document gives it. We only have design minimums (7.62 m east of the FEC railway, 5.791 m west). If it is not published, write "not published" with the documents you checked, and stop.
2. FHWA NBI navigation and under-clearance fields for structures 874541, 874542 and 874543 (Rickenbacker West and the fishing pier), NBI 876414 (Brickell Key Drive: length and width) and the Star Island bridge (id, span, width).
3. Venetian Causeway draw bridges 1 and 10: leaf length, hinge position, opening angle and clearance in open position (USCG drawbridge regulations, FDOT/county plans if public).
4. Deck elevation samples for the 874543 pier (only in `island-bridge-decks.csv`): as a clean table.

### E. Building heights and footprints on the islands (OSM, Overture, LiDAR only)
1. Real heights (LiDAR roof return or a published height) for the buildings that still carry a default: Star Island `ot-w192036286` (10 m), Palm Island `ot-w602074291`, Hibiscus Island `ot-r8388014`, and the Belle Isle `ot-w192461631` anomaly (ground reads 3.33 m).
2. Footprints we are missing on the Venetians (we have 584; an earlier cross-check suggested about 966, but that number is county-derived and must not be used as data). Find them from the newest OSM and Overture release and NOAA LiDAR building-class returns: report counts per island and the new footprints as a delta GeoJSON with provenance per feature. Needed: about +22 Biscayne, +57 San Marco, +44 San Marino, +77 Di Lido, +86 Rivo Alto, +2 Belle Isle, and +7 Star Island.
3. Flagler Memorial obelisk on Monument Island: height (we use 29.57 m), plinth and base dimensions, from the City or NRHP record.
4. Palm Island Park polygon and courts; swimming pools missing from OSM on Palm and Hibiscus are optional.

## Done when
Every task has a row, an `unmeasured`/`not published` with attempts, or a documented block; REPORT.md lists them; every cited URL is verified; no existing file changed; branch `codex/miami-specs-islands` pushed.
