# Lantern Point bridge: local investigation and fix

Worktree: `/private/tmp/lantern-bridge-black-screen`, branch `codex/lantern-bridge-black-screen`.
Investigation baseline: `eb935363fcfcfee62f6c25b6752647dbb6194c1a`. The findings below were recorded during local validation, before release.

## Reproduction and findings

The baseline production build generated `index--YPY1E5z.js`, matching the deployed site's script at investigation time. Installed Google Chrome, using WebGPU, reproduced the black world in a `?military` Base room after driving from the mainland through Harbor Key and across **Lantern Bridge** to Lantern Point. The relevant second bridge spans x=-10..10, z=-280..-370; its landing ends at z=-376. The earlier PR #424 crossing script stops at z=-275, short of this bridge.

The car reached z=-433.55. The HUD remained visible and both network snapshots and drawn-frame counters continued advancing. There were no recorded game-frame exceptions or device loss. Chrome reported an asynchronous WebGPU render-pipeline failure: a texture binding's multisampling flag disagreed with its shader layout. The world remained black after queued shader builds completed. Evidence: `/private/tmp/lantern-live/data.json` and `/private/tmp/lantern-live/end.png`.

Two changes are needed:

1. PR #424's deferred node builder used a partial renderer clone and yielded between shader-building stages. Some Three.js backend helpers still read the real renderer, and node resources are cached by renderer identity. The builder and backend could therefore disagree about render-pass state. Building each shader atomically against the real renderer, temporarily restoring its originating pass state, removes that inconsistency. State is restored in `finally` before yielding. Shader jobs remain queued across frames, and GPU pipeline compilation remains asynchronous. One shader can exceed the nominal 4 ms queue budget.
2. Loading Casa Luma and Palazzo Mare interiors added point lights to the world's global lighting list. That invalidated shaders throughout the scene, causing hundreds of simultaneous rebuilds and temporarily removing almost all world geometry. Scope those lamps to each mansion's materials, keeping outdoor sunlight and giving shared asset materials private copies. Loading the interiors then rebuilds their own materials instead of the whole world. The decorative fixtures and room illumination remain present.

Controls support both findings. On the same local route, the unchanged baseline lost the sky and car body, and rendered as few as 18 triangles (fullscreen passes). Synchronous shader builds restored the image. The atomic-builder-only change restored the final image but still allowed a transient 18-triangle frame. Adding scoped room lights kept millions of world triangles visible during the tested crossing. PR #432's car vertex-buffer fix remains intact; these reproductions occurred with it already present.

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

Release validation uncovered a related warm-up race: the first full-CI attempt grew by 20 geometries and 17 textures in the Medium soak, and by 16 geometries after the first Low unload. The cast/weapon warm-ups counted two renderer passes as completion even when deferred builds had skipped their meshes. Warm-up now keeps those meshes alive for two rendered animation frames after node and pipeline queues settle. The debug `drawAll` used by the existing streaming test likewise waits for queued work before reporting completion. Resource assertions and budgets are unchanged; the new head must pass the full suite before merging.

- Full Node 22 unit suite: **286 files, 2,101 tests passed**, including shader-state restoration, queued-build disposal and room-light ownership regression tests.
- Typecheck, lint and `git diff --check` passed. Production baseline build and fixed client builds passed.
- Real Google Chrome/WebGPU crossing: High passed twice; Medium passed. No black final image, GPU errors, game-frame errors or device loss in those fixed runs.
- High repeat: p95 33.4 ms, worst 66.7 ms. Medium: p95 33.2 ms, worst 50 ms. An earlier High run had a **1,133 ms outlier** despite retaining the image; its cause has not been established. This does not prove every crossing hitch is eliminated.
- Existing Low unload/reload resource test passed with its assertions unchanged.
- Existing Medium resource soak failed twice before joining: zero snapshots at its unchanged 60-second startup deadline. A separate diagnostic using the same pinned Chromium/WebGL2 showed startup progressing after roughly 79 seconds, then normal snapshots with no recorded frame errors. This explains the observed deadline failure but does **not** establish that its later resource-growth checks pass.
- The same Medium crash/collapse/three-lap resource test **passed in installed Chrome**, using a temporary config that changed only `use.channel` to `chrome`. Its resource assertions and limits were unchanged. This is useful hardware-browser coverage, not a substitute for the pinned software-renderer CI check. Log: `/private/tmp/lantern-soak-chrome.log`.
- The historical full-CI failures at PR #432 were actual counter failures: Low textures 158 vs expected 156; Medium geometries 458 vs allowed 439. They are not the same as this local startup timeout. Those assertions and budgets remain unchanged; no claim is made that all historical resource failures are resolved.
- Await Matt's own Chrome test before calling the original experience resolved. Normal moving-drawbridge timing, other hardware and sustained repeated mansion streaming remain additional coverage beyond this fixture.

## Lamps shown to Matt

These are interior light sources, not bridge street lamps. Casa Luma's lights illuminate its living-room ceiling and floor; Palazzo Mare's illuminate its chandelier hall and other rooms. The source points are invisible; the chandelier and other fixtures are separate geometry. Disabling the sources would darken the rooms without requiring removal of those fixtures, but would leave the unsafe shader builder unfixed.

Screenshots are in `/private/tmp/lantern-lamps/`: `casa-on.png`, `casa-off.png`, `palazzo-on.png`, `palazzo-off.png`. They show the fixed local game at night, with only those point-light intensities disabled for the comparison images.

The main checkout's unrelated untracked files and `/private/tmp/gore-reimagining` were left untouched.
