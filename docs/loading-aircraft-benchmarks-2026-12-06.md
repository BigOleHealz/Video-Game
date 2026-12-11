# Loading and aircraft benchmark comparison

Local production builds on the same Apple M2 Pro, using Chrome WebGPU, Medium quality, 1440 × 900 CSS, device scale factor 2 and an effective render ratio of 1.5. The baseline is 01e4ce87, one change ahead of the original diagnosis. That change replaced three traffic models. The patched commit is a1cc9d20. Timings include local hardware and driver variability.

## Time to play

| Event | Baseline median (three runs) | Patched median (three runs) |
|---|---|---|
| First WebSocket message since navigation | 5.11 s (5.10, 5.11, 5.16) | 4.58 s (4.56, 4.58, 4.64) |
| Loading screen cleared since navigation | 6.10 s (6.09, 6.10, 6.17) | 5.58 s (5.55, 5.58, 5.63) |
| First message to loading screen clearing | 0.99 s (0.99, 0.99, 1.01) | 0.99 s (0.99, 0.99, 1.00) |

Each trial launched a new Chrome process and browser profile, joined a fresh local server and used the same fixed in-game time. The operating system and GPU driver cache persisted between trials. The three-camera survey also recorded its own entries. The patched survey had a startup CPU profiler attached, so those timings are separate observations. They took 6.18 s before and 5.81 s after. The historical 26–33 s loading times came from an earlier session and are excluded from the paired medians.

A startup CPU profile of an intermediate build found about 0.90 s spent generating island collider grids. The final build ships 194,693 exact Float32 heights for 15 islands in a 475,322-byte gzip file. The client fetches it in parallel with startup. Once Rapier is ready the client allows up to 100 ms more for the transfer, then uses its original generator if needed. The socket opens alongside the first GPU draw. The gate checks two consecutive complete draws of the authoritative spawn view.

| First five seconds after entry | p95 frame interval | Slowest interval | Intervals over 100 ms |
|---|---|---|---|
| before 1 | 16.8 ms | 183.3 ms | 2 |
| before 2 | 16.8 ms | 116.7 ms | 2 |
| after 1 | 16.8 ms | 133.3 ms | 1 |
| after 2 | 16.8 ms | 66.6 ms | 0 |

## Mainland to Harbor Key

| Build and run | Frames | Median | p95 | p99 | Worst | Over 100 ms | Aircraft triangle cutter, inclusive CPU |
|---|---|---|---|---|---|---|---|
| Baseline 1 | 2846 | 16.7 ms | 33.3 ms | 33.4 ms | 117 ms | 1 | 36.67 ms |
| Baseline 2 | 2523 | 16.7 ms | 33.4 ms | 50.0 ms | 317 ms | 1 | 33.31 ms |
| Patched 1 | 2305 | 16.7 ms | 33.4 ms | 50.0 ms | 83 ms | 0 | 0.0 ms |
| Patched 2 | 2781 | 16.7 ms | 33.3 ms | 33.4 ms | 100 ms | 0 | 0.0 ms |

The route uses real sprint input with Chrome CPU sampling and crosses into Harbor Key. Frame time is measured between animation frames. Cutter time sums the sampled CPU under the triangle-copy routine across the route. Individual stalls can include renderer, browser, driver and scheduling work.

## Aircraft visual parity and cost

| Aircraft and body LOD | Gear | Legacy assembly | Prepared assembly | Triangles compared |
|---|---|---|---|---|
| ah-64-apache 0 | native | 36.08 ms | 0.170 ms | 42,368 |
| ah-64-apache 1 | native | 8.55 ms | 0.031 ms | 21,548 |
| ah-64-apache 2 | native | 8.00 ms | 0.035 ms | 12,065 |
| uh-60-black-hawk 0 | native | 25.84 ms | 0.032 ms | 53,187 |
| uh-60-black-hawk 1 | native | 11.19 ms | 0.039 ms | 25,880 |
| uh-60-black-hawk 2 | native | 7.43 ms | 0.035 ms | 16,522 |
| f-35b 0 | native | 38.47 ms | 0.079 ms | 77,870 |
| f-35b 1 | native | 14.43 ms | 0.049 ms | 29,832 |
| f-35b 1 | LOD0 override | 32.05 ms | 0.058 ms | 31,984 |
| f-35b 2 | native | 7.25 ms | 0.037 ms | 12,646 |
| f-35b 2 | LOD0 override | 26.62 ms | 0.064 ms | 14,918 |

All 11 comparisons matched on triangle positions and winding, normals, UVs, per-part pivots, material properties and encoded texture contents. These timings cover assembly after GLB decoding. The prepared files transfer 0.10–0.44 MB more per LOD with Brotli. The F-35B’s highest-detail file grew from 339 KB to 732 KB.

## Stationary scene survey

| View | Mean FPS before / after | p95 frame before / after | p95 triangles before / after | Renderer texture MB before / after |
|---|---|---|---|---|
| spawn | 60.0 / 59.6 | 16.8 / 16.7 ms | 3.29 M / 3.29 M | 647 / 636 |
| lantern | 58.1 / 58.1 | 16.8 / 16.8 ms | 5.97 M / 5.97 M | 1009 / 997 |
| air | 59.6 / 60.0 | 16.7 / 16.8 ms | 1.77 M / 1.77 M | 1112 / 1049 |

The scene survey uses 150 sampled frames per camera after warm-up. Live traffic and streamed content can vary. The aerial view comes after the two street visits.

## Lantern Point renderer controls

| Diagnostic configuration | Capped FPS before / after |
|---|---|
| normal | 58.1 / 58.1 |
| resolution1 | 58.3 / 58.4 |
| freezeShadow | 58.0 / 58.0 |
| skipReflection | 58.0 / 58.4 |
| hideGroup | 58.0 / 58.1 |
| normalAgain | 58.1 / 58.0 |

| Uncapped configuration | Mean FPS before / after | p95 frame before / after | Renderer texture MB before / after |
|---|---|---|---|
| stock | 69.4 / 69.4 | 17.9 / 17.2 ms | 1008.2 / 1007.9 |
| noMSAA | 83.8 / 79.2 | 13.9 / 14.7 ms | 994.2 / 994.2 |
| noPost | 77.8 / 70.5 | 14.3 / 16.3 ms | 731.4 / 731.4 |
| stockAgain | 69.5 / 67.0 | 16.5 / 17 ms | 1008.2 / 1008.2 |

The uncapped test collects 200 frames per configuration. Graphics switches apply only to the diagnostic browser. Both production builds used stock Medium rendering for their gameplay measurements.

## Server controls

| Scenario | Mean tick before / after | p99 before / after | Mean budget |
|---|---|---|---|
| 16-bot crash | 2.774 / 3.27 ms | 5.657 / 6.116 ms | 2 ms |
| Two ten-player rooms | 3.946 / 3.847 ms | 7.917 / 7.705 ms | 4 ms |

Both runs used the same server workloads and runtime-generated collider values. The client alone loads the precomputed file. The 16-bot gates are 2 ms mean and 4 ms p99. The two-room gate is 4 ms mean.

The WebGL2 smoke test blocked the terrain download. It reached play with 77 server snapshots and 0 frame errors.

The final production build, typecheck and lint passed. All 4,471 tests passed. GitHub’s CI and Low-tier draw-call check passed for the tested commit.

[Matched aircraft screenshots](../perf-results/loading-aircraft-visual-comparison.jpg)

[Raw samples, CPU profiles and benchmark scripts](../perf-results/loading-aircraft-2026-12-06.zip) · [Pull request](https://github.com/BigOleHealz/Video-Game/pull/1072)
