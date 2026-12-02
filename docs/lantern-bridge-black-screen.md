# Lantern Point bridge: local investigation and fix

Worktree: `/private/tmp/lantern-bridge-black-screen`, branch `codex/gpu-warmup-lantern-regression`.
Investigation baseline: `eb935363fcfcfee62f6c25b6752647dbb6194c1a`. The findings below were recorded during local validation, before release.

## Reproduction and findings

The baseline production build generated `index--YPY1E5z.js`, matching the deployed site's script at investigation time. Installed Google Chrome, using WebGPU, reproduced the black world in a `?military` Base room after driving from the mainland through Harbor Key and across **Lantern Bridge** to Lantern Point. The relevant second bridge spans x=-10..10, z=-280..-370; its landing ends at z=-376. The earlier PR #424 crossing script stops at z=-275, short of this bridge.

The car reached z=-433.55. The HUD remained visible and both network snapshots and drawn-frame counters continued advancing. There were no recorded game-frame exceptions or device loss. Chrome reported an asynchronous WebGPU render-pipeline failure: a texture binding's multisampling flag disagreed with its shader layout. The world remained black after queued shader builds completed. Evidence: `/private/tmp/lantern-live/data.json` and `/private/tmp/lantern-live/end.png`.

The original investigation identified two problems:

1. PR #424's deferred node builder used a partial renderer clone and yielded between shader-building stages. Some Three.js backend helpers still read the real renderer, and node resources are cached by renderer identity. The builder and backend could therefore disagree about render-pass state. Building each shader atomically against the real renderer, temporarily restoring its originating pass state, removes that inconsistency. State is restored in `finally` before yielding. Shader jobs remain queued across frames, and GPU pipeline compilation remains asynchronous. One shader can exceed the nominal 4 ms queue budget.
2. Loading Casa Luma and Palazzo Mare interiors added point lights to the world's global lighting list. That invalidated shaders throughout the scene, causing hundreds of simultaneous rebuilds and temporarily removing almost all world geometry. The initial prototype scoped lamps to mansion materials; current main instead uses a fixed global light pool (see integration below). Both approaches avoid changing the global light list when interiors load. The decorative fixtures and room illumination remain present.

Controls support both findings. On the same local route, the unchanged baseline lost the sky and car body, and rendered as few as 18 triangles (fullscreen passes). Synchronous shader builds restored the image. The atomic-builder-only change restored the final image but still allowed a transient 18-triangle frame. Adding scoped room lights kept millions of world triangles visible during the tested crossing. PR #432's car vertex-buffer fix remains intact; these reproductions occurred with it already present.

## Integration with current main

PR #437 subsequently landed the atomic shader-builder fix and a fixed global point-light pool. The final branch retains that pool for mansion lights too; the earlier room-specific-lighting prototype is not part of the final diff. It also retains the Palazzo parterre (#440), nearby-only base razor wire (#441), and casino seating visibility (#439).

The remaining changes finish GPU warm-up correctly, make the resource soak start from fully uploaded scenery, and add an actual Lantern Point driving regression. Mansion fixtures remain present.

## Try the fixed build locally

The local fixture starts beside a parked car on Harbor Key's north shore, facing the **second** bridge. Traffic, pedestrians, mansion streaming and normal graphics remain enabled. Both drawbridges stay down so the crossing is repeatable.

Open `http://localhost:8799/?military&stats` in Chrome. Press **E** to enter the nearby car, then **W** to drive north across the bridge. **S** brakes. Continue onto Lantern Point past the mansion loading area. Try both Medium and High graphics. Restart the fixture process to reset the car.

To rebuild and start it (Node 22 and pnpm 10.28):

```sh
cd /private/tmp/lantern-bridge-black-screen
pnpm install --frozen-lockfile
pnpm build
node tools/lantern-bridge-local.mjs
```

A Node 22 executable was also installed for this investigation at `/private/tmp/lantern-node22/node_modules/.bin/node`. Prefix commands with `PATH=/private/tmp/lantern-node22/node_modules/.bin:$PATH` if the shell defaults to another version.

The automated real-GPU Chrome crossing checks vehicle coordinates across the actual bridge, world-triangle counts, screenshot pixels, browser/GPU errors and device loss:

```sh
node perf/lantern-crossing.mjs high
node perf/lantern-crossing.mjs medium
```

Screenshots, frame traces and CPU profiles are written under `perf-results/lantern-*` (ignored by Git).

## Validation and limits

Release validation found two warm-up defects: fixed renderer-counter waits could finish while shader work was still pending, and the sidearm warm-up was frustum-culled underneath the world. Warm-up now observes each model's actual submitted color draws, then keeps a short frame grace period. Shadow/reflection draws and unfinished pipelines do not count. This avoids waiting for unrelated scenery queues to empty. The warm-up sidearm remains drawable.

The Medium soak's additional 20 geometries were traced to first uploads of already-loaded resort glass, signs, fountain details, terrace effects and a chair. Scene membership alone had misleadingly suggested pedestrians: an object can already be present without ever reaching the GPU. The debug `drawAll` explicitly bypasses shader deferral for one complete draw before both soak readings; keeping the entire city uncullable across many software-rendered frames is prohibitively expensive. This establishes a fully uploaded baseline while retaining the existing no-growth assertions. Full-CI validation is required before release.

A subsequent texture trace identified six late Riverside car maps: a three-frame warm-up could finish after only shadow geometry had uploaded. Car warm-up now observes the main-camera draw of every part with its original material, so shadow-only uploads cannot report color-texture readiness.

The actual crossing also exposed `Object3D.add()` being called without children while weapon pickups loaded. Pickups now wait quietly for model children; a regression test covers their eventual appearance.

- Full Node 22 unit suite after integrating PRs #437, #439, #440 and #441: **293 files, 2,129 tests passed**, including shader-state restoration, queued-build disposal, warm-up readiness and pickup loading regression tests.
- Typecheck, lint and `git diff --check` passed. Production baseline build and fixed client builds passed.
- Real Google Chrome/WebGPU crossing: High passed twice; Medium passed. No black final image, GPU errors, game-frame errors or device loss in those fixed runs.
- Latest shared-light-pool integration: Chrome High and Medium both retained the world, reported no browser/GPU/frame errors and recorded **zero global light-key changes**. Medium p95 33.4 ms, worst 66.6 ms; High p95 33.4 ms with a **16,882.6 ms stall**. This remaining High graphics/compositor stall is not fixed by this warm-up change and is being compared against current main.
- A pinned Chromium/WebGL2 diagnostic with a longer initial-join deadline (180 s locally instead of the committed 60 s) passed the otherwise unchanged Medium crash/collapse/lap resource assertions after the warm-up fix: **497 → 497 geometries, 276 → 276 textures, 22 → 22 render targets**. The committed tests retain their original deadlines and limits; full CI is the merge gate.
- Earlier combined build on PR #440, before the global pool in PR #437: both Chrome High and Medium crossings kept the world visible and reported no browser, GPU or frame errors. High p95 was 33.4 ms but had a **17,665.9 ms stall**; Medium p95 was 33.4 ms with a 750 ms outlier. The High gap was mostly idle main-thread CPU while snapshots continued, so it is not explained by a long JavaScript shader build. Its remaining graphics/compositor cause is under investigation.
- Earlier High repeat: p95 33.4 ms, worst 66.7 ms. Medium: p95 33.2 ms, worst 50 ms. An earlier High run had a **1,133 ms outlier** despite retaining the image; its cause has not been established. This does not prove every crossing hitch is eliminated.
- Existing Low unload/reload resource test passed with its assertions unchanged.
- Existing Medium resource soak failed twice before joining: zero snapshots at its unchanged 60-second startup deadline. A separate diagnostic using the same pinned Chromium/WebGL2 showed startup progressing after roughly 79 seconds, then normal snapshots with no recorded frame errors. This explains the observed deadline failure but does **not** establish that its later resource-growth checks pass.
- The same Medium crash/collapse/three-lap resource test **passed in installed Chrome**, using a temporary config that changed only `use.channel` to `chrome`. Its resource assertions and limits were unchanged. This is useful hardware-browser coverage, not a substitute for the pinned software-renderer CI check. Log: `/private/tmp/lantern-soak-chrome.log`.
- The historical full-CI failures at PR #432 were actual counter failures: Low textures 158 vs expected 156; Medium geometries 458 vs allowed 439. They are not the same as this local startup timeout. Those assertions and budgets remain unchanged; no claim is made that all historical resource failures are resolved.
- Matt reported that the game runs substantially better, but not perfectly. Normal moving-drawbridge timing, other hardware and sustained repeated mansion streaming remain additional coverage beyond this fixture.

## Lamps shown to Matt

These are interior light sources, not bridge street lamps. Casa Luma's lights illuminate its living-room ceiling and floor; Palazzo Mare's illuminate its chandelier hall and other rooms. The source points are invisible; the chandelier and other fixtures are separate geometry. Disabling the sources would darken the rooms without requiring removal of those fixtures, but would leave the unsafe shader builder unfixed.

Screenshots are in `/private/tmp/lantern-lamps/`: `casa-on.png`, `casa-off.png`, `palazzo-on.png`, `palazzo-off.png`. They show the fixed local game at night, with only those point-light intensities disabled for the comparison images.

The main checkout's unrelated untracked files and `/private/tmp/gore-reimagining` were left untouched.

## Follow-up validation checkpoint

Full CI on the first follow-up commit caught a real warm-up starvation bug: waiting for the entire world shader queue prevented pedestrian readiness within 180 seconds. The revised implementation observes only the warm-up meshes. The existing deadline remains unchanged.

The server benchmark also failed (CI mean 1.897 ms, p99 4.734 ms; budgets 2/4 ms). Unmodified main at `b771fd0d` reproduced a local failure, mean 2.040 ms / p99 4.315 ms. The follow-up has no server, shared-simulation or lockfile changes. This establishes that the failure is not unique to the patch, not that it is harmless; it remains an outstanding gate.

A repeat High crossing on the earlier follow-up had a 199.9 ms worst frame; the unmodified-main control had 133.3 ms. Hiding fine foliage gave 166.7 ms, with the same 33.4 ms p95. None repeated the 17-second stall. These runs do not establish foliage as its cause. The revised per-model warm-up crossing retained the picture with zero browser/GPU/frame errors and zero light-key changes (p95 66.7 ms, worst 200.1 ms).
