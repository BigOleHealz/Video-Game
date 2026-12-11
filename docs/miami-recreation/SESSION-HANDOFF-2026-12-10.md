# New Codex session handoff: Miami recreation research

> **Island supplement update.** If Claude is building the islands, start with the [pinned island requirements and data index](https://github.com/BigOleHealz/Video-Game/blob/a8a17c91f793fa33cd3088fee13999da86aafa6b/docs/miami-recreation/data/islands/README.md) at commit a8a17c9. It adds 4 m terrain, roof heights, bridges, streets, and waterfront landmarks. Use these controls to compare against the current island build.

> **Claude handoff update.** The research continuation was published at commit [`7bc65fb`](https://github.com/BigOleHealz/Video-Game/tree/7bc65fbefd09a31fcc61c169542a20e946df730a/docs/miami-recreation/data) on `codex/miami-data-handoff`. Start with the pinned [data index](https://github.com/BigOleHealz/Video-Game/blob/7bc65fbefd09a31fcc61c169542a20e946df730a/docs/miami-recreation/data/README.md), [rebuild requirements](https://github.com/BigOleHealz/Video-Game/blob/7bc65fbefd09a31fcc61c169542a20e946df730a/docs/miami-recreation/data/requirements.md) and [visual specifications](https://github.com/BigOleHealz/Video-Game/blob/7bc65fbefd09a31fcc61c169542a20e946df730a/docs/miami-recreation/data/visual-specifications.md). Locally, the published packet is in `/private/tmp/miami-data-handoff/docs/miami-recreation/data/`. The rest of this page records the earlier stop point and can be used to find background evidence. The data folder beside this historical note is the earlier snapshot.
> 
> Give Claude the pinned packet for the first South Beach and Brickell/Downtown pass. If you accept the proposed skyline, carry forward future-complete Waldorf Astoria, Cipriani and Baccarat, with visible cranes and unfinished floors at Okan, 1428 Brickell and Mercedes-Benz Places. Keep commercial use of county-derived assets pending a layer-specific rights decision. [Rights register](https://github.com/BigOleHealz/Video-Game/blob/7bc65fbefd09a31fcc61c169542a20e946df730a/docs/miami-recreation/data/rights.md).

**Stop point:** 2026-12-10. Matt asked to move this long research task into a fresh Codex session after context compaction. Continue from the files and checks below; do not restart the source survey or assume the city is fully specified.

## Latest user direction

- Research and specify the real Miami recreation as **measurements and requirements only**. Deliver separate documents/data folders Claude agents can read selectively. Do not design the implementation, write rendering/game/3D code, or integrate the city into the game.
- Favor realistic, recognizable 1:1 geography and silhouettes; minor details may be guessed when players are unlikely to notice. Use free, accurate sources. The attached [handoff request](/Users/bigolehealz/Downloads/miami-data-handoff-2.md) asks for data files, source/licensing notes, spot checks, and commit/push.
- **Newest correction:** The playable city may show a **future completed skyline**. Do not force every tower to its exact 2026 construction state. Some active construction sites should visibly retain cranes and unfinished floors. Keep `observed_2026_status`, `planned_architectural_height_m`, and measured current roof separate; do not mislabel a planned height as a 2026 measured roof. The user has not chosen which projects are future-complete versus crane sites, so propose a concise landmark-by-landmark choice in the next session after the evidence review.
- The user wants a new session **now** because they dislike work continuing after a long-context compaction. This handoff is the requested stopping point.

## Where the work lives

- Primary checkout: `/Users/bigolehealz/workspace/goy-theft-auto`, currently on unrelated branch `car-sound-voices` with preexisting untracked Miami dossier and other unrelated files. Preserve them.
- Isolated worktree: `/private/tmp/miami-data-handoff`, branch `codex/miami-data-handoff`, based on fetched `origin/main` `8ecff70c`. All newly exported data and revised docs are here, under `docs/miami-recreation/`.
- The latest folder is also copied back into the primary checkout's existing untracked `docs/miami-recreation/` for durable discovery by a fresh session. Treat the isolated worktree as the commit/push source; compare before modifying either copy.
- [Data README](data/README.md) and [requirements handoff](requirements/claude-city-rebuild-requirements.md) are the entry points. [Measured control index](requirements/pilot-control-index.md) is compact; each topic folder has deeper evidence and a `TASK.md`.

## What is complete

The seven requested data categories (eight files including README) exist in `docs/miami-recreation/data/`:

| File | Current result |
| --- | --- |
| `buildings-southbeach.geojson` | **1,637** valid unique county 2D footprint IDs; 1,537 county model heights, 4 NOAA LiDAR roofs, 96 labeled estimates. |
| `buildings-brickell.geojson` | **2,005** valid unique footprint IDs, including Downtown extension north to I-395; 891 county heights, 2 NOAA roofs, 1,112 labeled estimates. |
| `streets.geojson` | **1,559** segments (473 South Beach, 1,086 mainland); 1,215 pavement-edge width medians, 344 labeled lane-based estimates. Raw county `class`/`oneway` codes are preserved and not yet decoded. |
| `landmarks-southbeach.csv` | **20** requested buildings; 15 matched roof heights, 5 blanks explained. Two Commons file-page photos per row. |
| `landmarks-brickell.csv` | **30** skyline/complex/construction/historic rows; 6 construction/topped-out rows have planned heights separate from blank current heights. 15 rows lack suitable verified Commons photo links. The named >150 m register is still not exhaustive. |
| `nightlife-southbeach.csv` | **10** venues with source URLs and 2026 status. |
| `parks-beach.geojson` | **8** features; sand is a beach-management proxy, dune item only a reach reference, exact seawall absent. |
| `README.md` | Source/dates, counts, frame, height semantics, photo rights, county rights caveat, and gaps. |

The frame is WGS84 origin **(-80.1319218209989, 25.7746580174803)** at Ocean Drive/5th Street, projected to NAD83/UTM17N EPSG:26917, then local `x = E - 587042.3982486561`, `z = 2851015.7623790684 - N` metres. These `.geojson` files contain local `[x,z]` and **are not RFC 7946 lon/lat GeoJSON**.

Mandatory spot checks passed: Clevelander main roof polygon **#862931, 20.53 m NOAA LiDAR**, local `[98.37,-673.52]`; Breakwater main **#555003, 15.78 m LiDAR**, `[84.30,-589.34]` (separate lower 11.33 m part); Miami Tower/former Bank of America Tower **#212492, 184.10 m inferred county model roof part** at `[-5959.72,313.20]`, versus [published 190.5 m architectural top](https://www.skyscrapercenter.com/building/miami-tower/1963). [Wells Fargo Center Miami's operator](https://wellsfargocentermiami.com/overview/) says **647 ft / 197.2 m**; do not use a 236.3 m value from a same-name tower elsewhere. Completed Brickell Flatiron is [212.9 m architectural](https://www.skyscrapercenter.com/building/brickell-flatiron/959), replacing an older 224.3 m proposal.

All four GeoJSON collections parse, all feature IDs are unique, mandatory building/street fields are present, CSVs parse, and internal Markdown links resolve. **68** Commons photo links were API-checked for existing CC/public-domain file pages. The visual folder contains observations from **12 actually inspected photos**; the rest of the CSV photos have not all been visually analyzed.

## Provenance and cautions

- County 2015 model `HEIGHT` is **inferred feet × 0.3048**; unit is not formally documented by the layer. Many 2023 roof parts overlap 2015 geometry, so polygon count is not unique building count.
- New towers/complexes can have only broad podium polygons. Paramount's candidate #862816 is **not** a 213 m tower footprint; Okan has **no reliable** 2023 tower polygon. Brickell City Centre contains several towers, not one height.
- [Cipriani](https://ciprianiresidencesmiami.com/press/) structurally topped out in 2026; developer says approximately 950 ft while [CVU lists 286.2 m / 939 ft](https://www.skyscrapercenter.com/building/id/42864). [Waldorf Astoria](https://www.skyscrapercenter.com/building/waldorf-astoria-hotel-and-residences-miami/22859), [1428 Brickell](https://www.skyscrapercenter.com/building/the-residences-at-1428-brickell/45118), [Baccarat](https://www.skyscrapercenter.com/building/baccarat-residences-miami/42920), [Mercedes-Benz Places](https://www.skyscrapercenter.com/building/mercedes-benz-places/42450), and [Okan](https://www.skyscrapercenter.com/building/okan-tower/31311) are recorded as construction. The user permits a future-looking mixture, with cranes on selected sites.
- Miami-Dade's [Open Data Hub](https://opendata.miamidade.gov/) invites free download and sharing, but the item metadata does not explicitly grant commercial-game use. The dataset rights question must be resolved before embedding vectors in a shipped game. Commons photos require per-file attribution; no photos are bundled.
- Earlier research covers coastline/sand, ground/tide datums, bridge controls, rail vehicle sizes, highways, PortMiami, MIA runways, trees, and street-level photos, but the geographic data export is **not a complete Miami map**. The requirements doc lists high-impact gaps.

## Next session, in order

1. Read this handoff, [data README](data/README.md), [requirements handoff](requirements/claude-city-rebuild-requirements.md), and attached request. Adopt the **future skyline with selected crane sites** correction in the requirements and skyline CSV without altering historical source facts. Propose a short roster of future-complete versus construction landmarks for Matt's review; continue independent research while awaiting that preference.
2. Audit the 30-row skyline CSV against the newest correction: distinguish completed height, projected architectural top, observed 2026 status, and crane/unfinished appearance requirement. Check Icon Brickell address aliases and other uncertain component addresses. Fill more Commons photo references where licensed/available, and inspect the important images rather than passing all visual analysis to Claude.
3. Extend high-impact data if time: tower footprint matches; beach/dune/seawall geometry; full bridge and rail profiles; current construction dates; county class/oneway code definitions. Preserve source year, datum, ID, and confidence. Avoid coding the actual city.
4. Run focused validation of counts, landmark IDs, coordinates, CSV parsing, photo links, and internal links; correct any mismatch in README. Review exact file list to ensure no unrelated game change.
5. **Commit and push** the isolated `codex/miami-data-handoff` branch when reviewable, as the attached request authorizes. First `git add docs/miami-recreation` failed with `index.lock: Operation not permitted` because `/Users/bigolehealz/workspace/goy-theft-auto/.git/worktrees/miami-data-handoff` is sandbox read-only. Retry `git add`/commit through `exec_command` with `sandbox_permissions:"require_escalated"` and a narrow justification; auto-review may grant it. The GitHub remote is `BigOleHealz/Video-Game` (public). No PR, merge, or deployment was requested.

The current session intentionally stops at this handoff. Do not claim the export was committed or pushed: it has **not** been staged, committed, or pushed yet.
