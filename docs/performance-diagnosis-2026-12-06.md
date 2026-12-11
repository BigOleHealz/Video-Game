# Goy Theft Auto performance diagnosis, December 6, 2026

The biggest reproducible wait on this Mac is at game entry. The room is already sending data while the browser spends another 20 seconds preparing graphics pipelines. During movement, the browser also misses frames submitting the scene and can stall while preparing a newly visible model.

## What was measured

- Apple M2 Pro MacBook Pro, 19 GPU cores, 32 GB, installed Chrome using WebGPU on Apple Metal. Medium graphics, 1440 × 900 CSS pixels, device pixel ratio 2. Medium renders at 1.5× (2160 × 1350). The scene measurements and walk used a pinned 17:30 in-game clock.
- The existing localhost dev server was serving `51312454`. Built a separate checkout of `dc1e6923` (242 commits ahead) using Node 22.23.5, pnpm 10.28 and the production asset pipeline. The public lobby and both public hostnames served the same main bundle as that build, `main-CLfb8aQu.js`, during the later checks. The first public request returned a different bundle. This identifies the client at the time of the check.
- The stationary survey sampled 150 frames per camera after scene setup. A separate run kept the Lantern Point camera fixed and restored baseline after changing individual settings. Traffic and background asset work continued. Frame rate can change between visits to the same scene. The moving run used real player input and a CPU sampling profiler. GPU memory figures are renderer estimates and include render targets. The aerial view followed two earlier scenes, so its memory figure includes residency from travel.

## Entry takes 26–33 seconds on localhost

| Production-build event | Fresh browser run |
|---|---:|
| Load starts | 0.11 s |
| Socket connection begins | 5.66 s |
| First server message arrives | 5.73 s |
| Last measured WebGPU pipeline completes | 26.22 s |
| Loading screen clears | 26.24 s |

The browser completed 277 asynchronous render pipeline requests. Their lifetimes overlap. The first request began at 5.19 s and the median request spent 13.06 s in flight. This is elapsed time including queueing. The loading screen waits for pending pipelines to hit zero after the first snapshot, with a 30-second escape condition. A second production-build entry took 32.93 s. The existing dev server took 26.27 s with 251 pipeline completions. In the instrumented production run the browser had received 13.51 MB by playability, versus 63.35 MB in Vite development. A slow transfer can add to the wait, but the local socket-to-playable interval is already substantial. [Loading gate](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/main.ts#L6826) · [Pipeline creation](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/async-pipelines.ts)

## Movement exposes CPU work that a spawn benchmark misses

On a roughly 50-second sprint from the mainland to Harbor Key, the browser recorded 2,350 frame intervals. The median was 16.7 ms, p95 was 33.4 ms and p99 was 50.0 ms. The maximum was 133 ms. Harbor Key accounted for 4.97 seconds in frames longer than 33 ms, compared with 1.20 seconds on the causeway and 0.43 seconds on the mainland. The sums include the entire duration of each slow frame. The project's 20 ms Medium p95 target is specified for a drive at dusk and a collapse. This walking route is a separate stress case.

A source map regenerated from the same checkout produced byte-identical main JavaScript. On the profiled route, 70.8% of time-weighted main-thread samples lay within the renderer. Native GPU buffer writes alone took 10.0% self time. Three.js scene projection took 7.5%, the game's wrapper around per-object drawing took 6.6%, matrix-world updates took 4.3% and matrix multiplication took 3.8% self time. The renderer percentage includes nested work. These percentages describe CPU execution on the browser thread.

The 133 ms interval near mainland z = −4 contained the aircraft model preparation path. It converts attributes to floats, flattens geometry, labels triangles and repeatedly scans and copies their attributes into separate meshes for the airframe and its moving parts. That work runs on the browser thread when a model comes into range, even though loading the asset is asynchronous. A separate 83 ms mainland interval sampled the HDR image decoder. The CPU stacks distinguish these first-use hitches from sustained frame rate. [Aircraft processing](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/aircraft-view.ts#L823) · [Triangle copying](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/aircraft-view.ts#L959) · [Render submission wrapper](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/deferred-builds.ts#L326)

## Scene cost and frame pacing

| Medium view, production build | Mean FPS | p95 frame interval, browser RAF clock | p95 triangles | Renderer texture estimate |
|---|---:|---:|---:|---:|
| Default spawn | 47.8 | 33.4 ms | 3.20 M | 647 MB |
| Lantern Point street | 42.8 | 33.4 ms | 5.74 M | 1,009 MB |
| Above the bay | 46.6 | 33.4 ms | 1.94 M | 1,112 MB |

The repository's Medium budgets are 3 M triangles and 600 MB. During an eight-frame sample on Lantern Point, Palazzo Mare submitted about 1.27 M triangles per frame, street props 1.04 M (0.97 M in palms), and estate houses 0.49 M. Above the bay, fewer triangles still produced slow frames. Medium draws the color and normal targets with multisampling, plus ambient occlusion, bloom and SMAA. At 1.5×, the 12 largest entries in the Lantern Point texture ledger were all screen-sized, each around 23–31 MB. Material compression alone cannot recover that space. [Medium settings](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/quality.ts#L113) · [Post-processing passes](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/post.ts#L56)

On a separate warmed Lantern Point visit, baseline averaged 58.1 FPS before and after the switches. Reducing the ratio from 1.5 to 1 cut the renderer estimate from 999 to 892 MB and median render-submission CPU from 10.5 to 9.0 ms. Holding the sun shadow fixed cut median render CPU to 8.3 ms. Skipping reflections or hiding the eight palm meshes also stayed around 58 FPS. A stationary scene close to the refresh ceiling is a poor test of whether an optimization fixes traversal. The existing dev build was also close to 60 FPS at a warmed spawn. The client CI suite explicitly reports frame timing without gating it on the software renderer, and its off-spawn camera gate measures Low-tier triangles. [Client performance suite](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/perf/slice.spec.ts#L5)

A second experiment lifted Chrome's refresh cap and kept the same camera, ratio, scene content and Medium quality. Each row represents 200 frames after warm-up in a new browser context. These are throughput measurements under diagnostic flags.

| Renderer configuration | Mean FPS | p95 frame interval | Renderer texture estimate |
|---|---:|---:|---:|
| Stock, before | 75.6 | 24.5 ms | 1,025 MB |
| Only hardware MSAA disabled | 80.8 | 14.9 ms | 1,040 MB |
| Direct render, bypassing post-processing, hardware MSAA retained | 84.6 | 15.2 ms | 774 MB |
| Stock, restored | 70.4 | 19.0 ms | 1,046 MB |

Both interventions beat both surrounding stock runs. The post-processing chain cost roughly 250–270 MB in this camera comparison. It is worth testing its individual passes and evaluating image quality at 1.5× without MSAA. The timing run by itself cannot assign the combined difference to one effect. Separate per-pass hardware timestamp sums exceeded the displayed frame interval by several times, so they were excluded from the cost ranking.

## Server headroom

The public health endpoint sampled with one player reported 0.986 ms mean and 2.444 ms max simulation tick. A later idle sample showed an empty room. The health window measures the last 300 ticks and excludes work done after the tick callback, including snapshot dispatch. These observations do not establish high-load network or host performance.

The local unthrottled 16-bot crash benchmark measured 2.532 ms mean and 5.068 ms p99 versus gates of 2 and 4 ms. It destroyed seven chunks and averaged 5,112 bytes per snapshot. The separate production-layout test of two 10-player rooms measured 3.792 ms mean across both rooms, 7.253 ms p99 and 18.022 ms max. It passed its 4 ms mean gate with about 5% headroom. Bots run in the benchmark process. Its RSS is unsuitable as an estimate of a hosted game server's memory use. [16-player benchmark](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/server/perf/load.ts) · [Two-room benchmark](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/server/perf/rooms.ts)

In a separate sampled server run, an 18-second steady-state window contained about 1.73 CPU-seconds under `Room.step`, including 0.76 s in the simulation step called by input handling. Character movement sweeps and vehicle collision were prominent. The process also spent 0.35 s in packet encoding across all callers, including the co-located bots. These inclusive values overlap. Together with the unprofiled timings, this supports targeting collision work and measuring server-only snapshot cost under load. The one-player health sample gives little reason to expect that scaling the host would cure local frame stalls.

## A repeated upload with no camera movement

On a fixed Lantern Point camera, the seven seabed-growth instance-matrix buffers accounted for 499,776 bytes uploaded per frame, across 40 frames. The game repicks the visible plants after four metres of movement, yet marks their buffers as dynamic. In the bundled Three.js renderer, dynamic attributes upload even when their version has stayed the same. This is a concrete source of unnecessary buffer traffic. The walk profile's 10% in buffer writes includes many other buffers. To verify a patch, count uploaded bytes while stationary, then check that crossing the four-metre threshold still updates the visible plants. [Seabed update and buffer usage](https://github.com/BigOleHealz/Video-Game/blob/dc1e6923/packages/client/src/reef/seabed-growth.ts#L58)

## Measurement limits

Hosted HTTP, lobby and build checks succeeded. The public server requires an invite code. The clean guest browser did not complete a hosted play session, so the gameplay numbers here come from local builds. Private Render CPU and memory history was unavailable without workspace selection. The initial local spawn survey also overlapped an attempted hosted connection. The dedicated moving, fixed-camera intervention and server measurements ran sequentially. No phone or player-specific trace was available.


## Fix order and acceptance checks

1. **Shorten the path to the first playable frame.** Instrument pipeline requests by scene group. Prioritize pipelines required for the spawn, then admit the rest after play begins. Compare first socket message, playability timestamp and missing foreground geometry on a clean browser profile.
2. **Move aircraft mesh splitting into the asset build.** Ship the material and moving-part geometry ready for rendering, preserving rotors, landing gear, doors and breakable parts. Repeat the mainland-to-Harbor Key sprint and compare the slowest first-encounter frames.
3. **Recover steady rendering headroom.** Start with 1.5× Medium MSAA and post-processing, compare image quality and frame times on the moving route, and verify texture residency after visiting multiple areas. On the CPU side, remove recurring uploads of unchanged data and measure draw-submission cost at Harbor Key. Keep the palms during the first pass: hiding them alone produced essentially the same warmed frame rate.
4. **Track full-room simulation separately.** Profile collision sweeps, vehicle contact and server snapshot encoding on a server with remote bot clients. Compare the existing crash and two-room tests before increasing capacity.

The raw frame samples, CPU profiles, reproduction scripts and server logs are in the [local evidence archive](../perf-results/performance-diagnosis-2026-12-06.zip). The browser scripts refer to the temporary `/private/tmp/goy-perf-dec06` checkout and `/private/tmp/goy-dec06-evidence` output directory. The unmodified game benchmarks are `perf/crossing.mjs`, `packages/server/perf/load.ts` and `packages/server/perf/rooms.ts`.
