# Claude Opus 5.5 handoff: are these performance improvements worth fixing?

Prepared December 2, 2026. This is a request for an independent assessment, not an implementation request.

## Task for Claude

Review the findings below and decide which optimizations are worth doing for Goy Theft Auto. Matt's priority is **large performance gains relative to the visual or gameplay value sacrificed**. Also weigh engineering effort, regression risk, and confidence in the evidence.

Challenge the proposed ranking. Distinguish measured results, code observations, and hypotheses. Recommend **fix now**, **measure first**, or **defer** for each candidate, with a short explanation. A reduction in triangles or draw calls alone is not sufficient evidence of a worthwhile frame-rate improvement.

Read the relevant code before reaching a verdict. Identify the smallest useful implementation or experiment for the top candidates. Do not implement, push, merge, deploy, or remove features as part of this review. Matt wants to decide whether the work is worth pursuing first.

## Repository and audit baseline

- Primary workspace: `/Users/bigolehealz/workspace/goy-theft-auto`
- Repository: `BigOleHealz/Video-Game`
- Audited commit: `b1dde1bb969dcb0256a365c9a3e40108dc819b66`
- Isolated audit checkout: `/private/tmp/game-performance-review`, branch `codex/performance-review-dec02`
- The audit refreshed `origin/main`; the primary checkout was still at `b771fd0d`. There were 526 changed files between those revisions. Do not review only the older primary checkout and assume it is current.
- No optimization was implemented or deployed. Temporary browser toggles measured costs, and an audit report was written. The deployed Render revision was not checked.
- Read the applicable `AGENTS.md` before working. Preserve the primary checkout's unrelated untracked files, including its existing visual-polish handoff and `tmp-shadow-check/`, and other feature worktrees.
- If main has advanced, check whether the findings still apply. Record the revision you actually review. Historical measurements below belong to the pinned audit commit.

## Candidate 1: adaptive 3D render resolution

**Measured:** At High quality on a simulated high-DPI display, changing pixel ratio from 2 to 1.5 gave:

| Metric | Baseline before | Ratio 1.5 | Restored baseline |
|---|---:|---:|---:|
| Median frame time | 22.5 ms | 19.0 ms | 23.8 ms |
| p95 frame time | 31.6 ms | 21.1 ms | 30.7 ms |
| Reported texture allocation | ~1,910 MB | ~1,771 MB | ~1,910 MB |

This is approximately 16–20% lower median frame time and 31–33% lower p95 in this view. Pixel count falls by about 44%; that is not the same as a 44% frame-time improvement.

**Code observation:** `packages/client/src/main.ts:356` sets pixel ratio once. `packages/client/src/quality.ts:111` chooses Auto's initial tier from device hints. The comment mentions a frame-time governor, but none was found. High caps pixel ratio at 2; Medium at 1.5.

**Proposed benefit/cost:** Preserve scene contents and gameplay while trading some fine sharpness for steadier frames. The HTML HUD can stay at native resolution. A dynamic controller itself has not been built or tested.

**Questions:**

- Is a simple lower High pixel-ratio cap or a separate resolution setting better value than a dynamic governor?
- How should a governor distinguish sustained rendering pressure from shader compilation, loading, background tabs, and server/network stalls?
- What bounds, hysteresis, cooldown, and manual-setting behavior would prevent distracting resolution changes?
- Does this remain a meaningful win on actual target devices, including Medium and WebGL2?

## Candidate 2: actual GPU texture compression and texture residency

**Measured:** Near Lantern Point, the final Medium texture inventory was about **978 MB**, versus the **600 MB Medium budget**. An earlier run measured about 949 MB. Approximately **742 MB** in the final inventory were ordinary non-render-target image textures. High measured around 1.4 GB at ratio 1 and 1.9 GB at ratio 2.

These are renderer-reported allocation estimates, not an OS measurement of physical VRAM, and not evidence that compression has already improved FPS. Render targets, depth textures, and framebuffer textures also consume memory; compressing asset images will not eliminate all of that allocation.

**Code observation:**

- `tools/assets/src/cli.ts:63` detects `toktx` and uses its presence in the asset-cache key.
- The model build at approximately line 88 nevertheless always uses `textureCompress({ targetFormat: 'webp', ... })`. Standalone tiling material maps also write WebP.
- `packages/client/src/assets.ts:53` already configures a KTX2 loader for model assets. Standalone material sets use a different texture-loading path.
- The Dockerfile does not install the KTX tooling. Installing it alone would not change the unconditional WebP output.
- WebP reduces transfer size; it does not provide GPU block compression after upload.

**Proposed benefit/cost:** Potentially substantial GPU-memory savings with limited visual loss if the texture formats and quality settings are chosen well. The size of the benefit, transcoding cost, and visual differences are unmeasured.

**Questions:**

- Is GPU compression the best next memory improvement, or are oversized textures, duplicate model/LOD textures, and venue residency more important?
- Which subset of textures should be converted first to prove value with a small change?
- What color-space, normal-map, alpha, mipmap, WebGPU/WebGL2, and device-format constraints matter here?
- What changes are actually needed in the build, cache keys, manifests, standalone material loader, and Docker image?
- How should we measure decoded GPU allocation, download size, load/transcode time, and visual quality without mistaking one for another?

## Candidate 3: water-reflection scheduling

**Measured:** High currently renders the reflection every frame. A diagnostic skipping every second reflection render gave:

| Metric | Baseline before | Half-rate reflection | Restored baseline |
|---|---:|---:|---:|
| Median frame time | 18.3 ms | 16.3 ms | 17.0 ms |
| Renderer CPU | 15.60 ms | 13.60 ms | 14.55 ms |

The test view had little visible water. Medium already updates every other frame; halving its updates again saved CPU but did not meaningfully improve median frame time in this test. The diagnostic was a temporary render hook, not a completed change to the reflection scheduler.

**Code observation:** `packages/client/src/water/water.ts`, especially `trimReflection`, already limits reflected content, reuses sun shadows, and supports an update interval. Tier settings are in `quality.ts`.

**Questions:**

- Would changing High's fixed interval deliver most of the benefit at much lower complexity than visibility-aware scheduling?
- When would stale reflections become noticeable: boats, moving cameras, shoreline views, or rapid turns?
- Can we reliably avoid reflection work behind opaque scenery or indoors without an expensive visibility test?
- What waterfront and moving-camera comparisons are needed before calling this worthwhile?

## Candidate 4: server collision and snapshot work

**Measured:** The existing unmodified `pnpm perf:server` test used 16 bots for 20 seconds and failed the local CPU gates:

| Metric | Result | Local gate |
|---|---:|---:|
| Mean tick | 2.407 ms | 2 ms |
| p99 tick | 5.730 ms | 4 ms |
| Maximum tick | 8.131 ms | — |

The test destroyed 11 chunks. Post-GC heap growth was negative. Process RSS was 526 MB **including the in-process bot clients**; this does not establish production server RSS. Default rooms are normally 10 players, so this test alone does not establish production capacity or live lag.

A separate CPU-profiled run also failed; its slower times include profiler overhead. In the final roughly 20.5 seconds of that profile, inclusive samples attributed about 1.78 seconds to `Room.step` and 0.44 seconds to `moveCharacter`; codec encoding accumulated about 0.30 seconds. Treat these as leads, not expected savings. The profile includes bot-client work; verify which encoding samples belong to server snapshots.

**Code observation:**

- `packages/shared/src/physics.ts:466` / `:596`: character movement and the Rapier controller sweep.
- `packages/server/src/game-server.ts:217`: per-recipient snapshot construction calls several recipient-independent list builders inside the socket loop.
- Some snapshot content is intentionally recipient-specific: acknowledgments, destruction/glass delivery, and visibility filtering must remain correct.

**Questions:**

- Is this a reproducible regression at the current target revision and normal room capacity, or primarily a benchmark/environment issue?
- Would hoisting shared list construction yield a worthwhile saving before touching collision behavior?
- Where does character-controller time actually go, and is there a safe optimization that preserves client/server prediction parity, stairs, rubble, bridges, and destructible buildings?
- Is the engineering and synchronization risk justified compared with the rendering opportunities?

Retain the simulation cadence and interactions. Do not infer that reducing tick rate, crowd size, or player capacity is the right fix from this profile.

## Candidates that currently have weaker evidence

- **Fine foliage:** a historical nighttime run had suggested a gain, but the warmed daytime retest found High medians of **19.7 → 19.7 → 19.7 ms** with fine foliage hidden between baselines. Medium was **16.2 → 16.1 → 16.3 ms**. Roughly 0.7 million rendered triangles disappeared on High without a meaningful median gain. Boxwood leaf cards already do not cast shadows (`foliage.ts:445`). Require a demonstrated bottleneck before reducing garden detail.
- **Chandeliers/interior decoration:** removing about a million rendered triangles gave High medians of **17.0 → 16.7 → 16.7 ms**. Their LODs are poor: the small chandelier changes 29,636 → 29,322 triangles, the large one 121,090 → 107,524. Palazzo furniture defaults to LOD0. Better LODs and room visibility are candidates, but frame-time benefit remains weak. Destructible walls and windows make blanket exterior/interior hiding incorrect.
- **Shadow update rate:** half-rate shadows saved around 1.6 ms renderer CPU in a stationary High view, but less than 1 ms median frame time and no p95 improvement. Static-shadow caching would need correct invalidation for camera movement, actors, bridges, and destruction.
- **Antialiasing:** Medium/High use four-sample MSAA plus SMAA (`main.ts:337`, `post.ts:85`, Three's `PassNode` inherits `renderer.samples`). Benchmarking a single method may be worthwhile; neither a speedup nor acceptable edge quality has been demonstrated.
- **Offscreen character animation:** nearby pedestrians still update animation outside the camera view. Potential CPU savings are unmeasured. Visible shadows, animation continuity, ragdolls, and combat state complicate throttling.
- **Removing sea life or zombie features:** poor justification from the existing subsystem tests, which measured 0.0085 ms for the marine step and 0.0829 ms for the zombie step. Those figures are for those subsystem checks, not the whole cost of their features.

Several older opportunities were already addressed by the audited main: duplicate mansion geometry, shared texture-set uploads, smaller Medium ORM maps, distant military-base detail on Low, various Low draw-call reductions, and shader/server warm-up fixes. Verify current behavior before recommending those as new work.

## Measurement limits and acceptance criteria

- Local production build; Node 22.23.5 and pnpm 10.28.0. Installed Chrome with WebGPU; follow-up adapter identified Apple / Metal 3.
- One fixed Lantern Point daytime view, 1280×900 CSS pixels, hour 14:00. Camera `[2.5,3,-412]`, looking at `[2.5,2,-455]`. Traffic and pedestrians remained active.
- Each variant used 180 retained frames after discarding 10, surrounded by restored baselines. Dynamic crowds and other processes can introduce noise. Near-60-fps measurements may conceal improvements in available rendering capacity.
- Renderer CPU is synchronous render-submission time, not GPU execution time. GPU timestamp readback was disabled.
- The first foliage comparison had late model/shader draws and was excluded. A follow-up explicitly built and warmed the view before retesting. Use the warmed results above.
- No page or game-frame errors were recorded in the completed comparisons. Stationary screenshots do not establish quality during movement, at night, in combat, on mobile, or under WebGL2.
- Medium's warmed scene drew about **5.4 million triangles** against its **3 million target**. Current budget gates mostly cover the initial spawn. Consider representative locations and destruction scenarios; avoid making expensive CI broader without a concrete need.
- All asset/client/server builds completed. No implementation patch was created, so patch unit tests and full CI were not run. The existing server performance gate failed as described above.

For any recommended fix, specify a small acceptance experiment: the target hardware/backend, representative scene or route, frame-time or allocation metric, visual comparison, and gameplay behavior that must remain correct. Separate evidence needed to approve the idea from checks needed to ship it. Follow repository full-CI rules if later authorized work changes hot server paths, prediction/netcode, budgets, or test infrastructure.

## Requested response

1. A ranked table: candidate, **fix now / measure first / defer**, confidence, likely benefit, visual/gameplay cost, effort, and main regression risk. Use qualitative benefits where there is no defensible numerical estimate.
2. Any errors, overclaims, or missing considerations in this audit. Explicitly say if the proposed order should change.
3. The best first one or two small changes or experiments, with concrete acceptance criteria.
4. What to leave alone for now, and what evidence would change that decision.

The provisional audit order was resolution control, texture compression, reflections, then server work. You are being asked to assess that order independently.

## Supporting local artifacts

The handoff above is self-contained. These optional artifacts are under temporary paths and may not persist or be available on another machine:

- Detailed audit: `/private/tmp/game-performance-review/docs/performance-review-2026-12-02.md`
- Browser comparison script: `/private/tmp/game-performance-audit.mjs`
- Initial raw frames/screenshots: `/private/tmp/game-performance-results/report.json` and adjacent PNG files
- Warmed follow-up script: `/private/tmp/game-performance-followup.mjs`
- Warmed frames and full texture inventories: `/private/tmp/game-performance-followup-results/report.json`
- Unprofiled server log: `/private/tmp/game-performance-server.log`
- Profiled server log: `/private/tmp/game-performance-server-profile.log`
- Server CPU profile: `/private/tmp/game-performance-results/server.cpuprofile`

If the temporary artifacts are unavailable, use the measurements here as reported evidence and label any fresh verification separately. Do not present them as measurements you personally reproduced.
