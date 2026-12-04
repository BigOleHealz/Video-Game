# Tropical islands implementation survey

Status: coordinate-independent foundation in progress, 2026-12-04. Island footprints are **not fixed**.

## Source and clearance status

- The island worktree is `/private/tmp/tropical-islands`, branch `codex/tropical-islands`, based on main `f38d9a8`. It contains no bridge owner's edits.
- The bridge worktree `/private/tmp/airport-south-rotation`, branch `codex/isla-larga-long-highway`, is still dirty at `e4a931d`. Its fixed crossing, airport ramps, and channel are not a stable committed integration target. No island coordinate can be finalized from this snapshot.
- Current shared source proposes the bridge at x 43..5800 around z -9; airport interchange bounds x 245..1300; shelf north edge z -580; cruise channel x 3000..3200 with 40 m shoulders and 200 m approach reserve. The plan's candidate dry-land envelopes are Palm Cay x 1450..1920, z -470..-170; Mangrove Key x 2130..2470, z -510..-250; Turtle Rocks x 2690..2820, z -370..-200. These are planning boxes, never land collision.
- A maximum 45 m apron on each planning box leaves 120 m of water between Palm and Mangrove and 130 m between Mangrove and Turtle. The Palm apron starts x 1405, 105 m east of the plan's interchange reservation x 1300 edge. Turtle's east apron ends x 2865, 95 m west of the channel's x 2960 shoulder. Mangrove's north apron reaches z -555, 25 m south of the shelf edge. A script against the disposable branch snapshot checked all 270 actual bridge pier footprint rectangles: the nearest proposed outer-apron box is Palm at **106.75 m**, Mangrove **186.75 m**, Turtle **136.75 m**. The nearest old patch reef is more than 1 km from Palm's apron. Branch cruise-channel, bridge and airport-interchange focused tests passed **38/38**. These are still **box-only preflight margins**, not final polygon/route clearances. The bridge deck, ramp curves, actual coast necks, full channel approaches and water depths require final checks against a committed bridge target.

## Provisional performance baseline

The current uncommitted bridge worktree was copied to a disposable snapshot; no test wrote to the owner's worktree. A single `pnpm perf:server` run with 16 bots for 20 seconds produced 691 ticks, mean **1.884 ms**, p99 **4.22 ms**, RSS **688.5 MB**, mean snapshot **4,984 bytes**, and 1.04 MB heap growth. The p99 misses the harness's half-service 4 ms gate, and the process RSS exceeds the 512 MB service target. This local RSS includes the bot clients in the same process, so it is not a service-only RSS measurement. The bridge branch's earlier recorded run was 2.487 ms mean, 4.686 ms p99 and 638.3 MB RSS, with a different snapshot and workload. Neither single run is a stable comparison.

The disposable production browser build used SwiftShader. Low at the established spawn measured **11.03 MB** first download, **249 draws / 693,876 triangles** at noon and **252 draws / 695,610 triangles** at night, with **134.3 MB** textures. Its traffic-independent world triangles plus worst allowed traffic were **835,033**, so the existing 800k triangle gate failed before island code. SwiftShader p95 frame time was 616.2 ms and does **not** measure the real Low device frame-time budget. A separate Low camera pass, at noon with traffic hidden, passed the 800k view triangle gate:

| Expansion view | Draws | Triangles |
| --- | ---: | ---: |
| Mainland bridge approach | 101 | 167,644 |
| Airport ramps | 100 | 155,922 |
| West bridge | 62 | 130,964 |
| High span | 69 | 134,192 |
| Cruise channel | 61 | 128,670 |
| Proposed island-chain aerial view, before islands | 57 | 124,418 |

The first Medium run did not receive game snapshots within its 60-second startup timeout under SwiftShader. A longer-timeout retry passed: **14.78 MB** first download, **543 draws / 2,356,425 triangles** at noon, **688 draws / 2,592,781 triangles** at night, and **398.5 MB** textures. The download is only 0.22 MB below the 15 MB gate, so island assets must stream after first load. SwiftShader Medium p95 was 2,437.3 ms; it does **not** measure the laptop GPU budget. No physical Low/Medium GPU or 30-minute revisit measurements exist yet.

## Shared contract and ownership

The initial coordinate-independent `coast-polygon.ts` defines an implicit closed ring with one shore class per edge. It supplies exact signed shore distance, closest edge and outward normal, structural validation, concave-ring triangulation, bounds for broad phase, and polygon-to-polygon/rectangle clearances. `Land.coast` is optional, and `landContains`/`onLand` use the ring when present. Existing rectangular lands keep their old behavior; nine focused test files passed **124/124** at the first checkpoint, and the new triangulation test passed separately, plus shared typecheck and focused lint. `coast-mesh.ts` now refines the exact concave ring with shared edge midpoints and samples one height function for both visual and collider vertices. Its cove test caught and eliminated a grid-clipping method that filled part of a water notch. A 470 × 300 m concave synthetic near mesh stayed below **100k triangles** at 4 m spacing; its far mesh stayed below **10k** at 20 m spacing, with matching total area and upward winding. `coast-route.ts` samples foot routes against that same coast and height function, measuring shoreline inset and maximum grade so a dry loop cannot silently cross a cove. `coast-apron.ts` gives sand, limestone and mangrove edges distinct shallow profiles and returns to the ordinary shelf within 45 m. The four pure foundation test files pass **13/13**. Shared water occupancy, beach ground and seabed now branch on the polygon and apron; focused water/swim/offshore tests passed **36/36**. The map baker now draws true coast outlines, and `client/water/coast-field.ts` bakes a local RGBA shore field for distance, depth, substrate and wind exposure; focused client map and field tests pass. Full monorepo typecheck and focused lint pass. These are geometry costs and contract checks, not full scene draw or gameplay measurements. The client water shader and apron mesh are connected below; no island land has been registered. A rectangle remains only a broad-phase envelope for future polygon lands. The contract is **not yet frozen**: cave volumes, terrain height and collision seams must be integrated and checked after the bridge target stabilizes.

The generic Rapier ground now uses a coast trimesh with the same 4 m triangulation and height query as the client render ground. A concave water notch has no ground collider, adjacent old rectangular ground remains present, and a render test compares every triangle index and vertex to the collider mesh with only a 1 cm visual lift. Polygon beaches render from that ground mesh; old rectangular beach geometry is unchanged. Focused physics/render/beach tests pass **5/5**, monorepo typecheck and focused lint pass. This was the ground-surface checkpoint; the cave-mouth cliff seam is described below.

The water renderer now keeps polygon coasts out of its old rectangular foam and shelf inputs. A 512² RGBA field per coast supplies shore distance, bottom depth, substrate and windward exposure to the existing water shader on every tier; Medium/High also render a 4 m local apron mesh using the shared seabed profile. A synthetic 470 × 300 m concave coast stays below **25k apron triangles**, and its sampled cove bottom agrees with `seabedY` within the test's 1 cm tolerance. Existing water scene, shader-construction and field tests pass **25/25**; the new polygon-water tests pass **2/2**. Monorepo typecheck and focused lint pass. These checks do not yet establish real GPU frame cost or verify the shader visually with three actual islands. The bridge target remains uncommitted.

The cave seam now has locally refined terrain cutouts in the shared triangulation. The render and Rapier ground both omit the same triangles; an inland skylight and a dry/sea mouth cutout can meet the coast. Classified limestone cliff panels share their opening spans with collision and rendering, leaving a mouth open at walking/swimming height while retaining the submerged cliff below it. `nearestShore` uses the polygon's actual limestone edge and excludes open mouths. The focused cutout, cliff, physics and render tests pass **8/8**; monorepo typecheck and focused lint pass. Cave tunnel floors, ceilings, three-mouth connectivity and actual route testing remain island-specific work. The generic cliff uses a temporary concrete material until limestone dressing is integrated and visually measured.

Dog swimming now tests the polygon instead of its rectangular envelope and can reach a sand-class edge through a flooded cove. Tyre surface uses the real coast; the city's 1 m lawn grid explicitly excludes polygon islands, avoiding a large allocation over the bridge-to-island span. Synthetic notch, dog exit, surface and existing city tests pass **10/10**; monorepo typecheck and focused lint pass. This is a deterministic traversal check, not an end-to-end pet or boat landing run.

`coast-clearance.ts` now accepts island coast polygons, apron reaches, a final shelf rectangle and named protected footprints. It checks exact polygon gaps after subtracting both aprons, airport/bridge/channel reservations after subtracting each apron, shelf containment, and that each broad-phase land box encloses its coast. A synthetic boundary-case test passes at exactly 120 m between apron rims, 90 m from airport/pier, and 75 m from a channel reserve; moving any boundary inward produces a named measured failure. Tests pass **2/2** with monorepo typecheck and focused lint. The actual bridge branch is still dirty, so this validator has **not** certified the proposed island footprints.

`coast-landing.ts` now checks a boat centreline with 6 m clearance on either side, at least 40 m of final approach, a sampled 20 m turn circle, at least 1.5 m of water, and a sand-class dry exit within 25 m of the stop. Synthetic pass/fail tests pass **2/2**, with monorepo typecheck and focused lint. This preflight does not replace driving both existing hulls, disembarking, and returning in an integrated run.

The lead owns `packages/shared/src/world/block.ts`, `water.ts`, `physics.ts`, `swim.ts`, the island registry, server room/dog/treasure integration, client ground/water/shore/map/main integration, all end-to-end tests, baseline comparisons and branch history. The separate island workers will own only new per-island definition, view, cave and focused test modules once the shared interface passes server/two-client checks:

| Worker | Reserved new modules |
| --- | --- |
| Palm Cay | `packages/shared/src/world/palm-cay.ts`, `packages/shared/src/sunbreak-caves.ts`, `packages/client/src/islands/palm-cay-view.ts`, `packages/client/src/islands/sunbreak-caves-view.ts` |
| Mangrove Key | `packages/shared/src/world/mangrove-key.ts`, `packages/client/src/islands/mangrove-key-view.ts` |
| Turtle Rocks | `packages/shared/src/world/turtle-rocks.ts`, `packages/client/src/islands/turtle-rocks-view.ts` |

All workers may add focused tests beside their owned modules. They will not change shared land/water/physics/map registration or the bridge worktree. The lead reviews one worker result at a time before central integration.

## Next gates

1. Repeat the provisional server and browser baseline against the final committed bridge target; add real-device Low/Medium frame timing and a 30-minute resource soak.
2. Integrate polygon terrain, water, collision and map consumers; validate old rectangular lands and cross-client/server samples.
3. Recheck exact island/apron/pier/channel/shelf clearances and freeze the island interface before delegating builds.
