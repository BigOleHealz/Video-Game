# The precision gate: 32-bit positions between 16 and 32 km

Ticket #1645 (requirement NORTH-31). Measured 2026-12-12 in the cloud container: 4 cores, Node 22, headless Chromium with SwiftShader.

## Verdict

| Position (world z) | Float32 step | Verdict |
| --- | --- | --- |
| control (spawn, z 0) | 0.004 mm | fine (the reference) |
| −15000 | 0.98 mm | **fine**: the same 1 mm band as Miami's core, which already ships |
| −20000 | 1.95 mm | **fine with named fixes** |
| −27500 | 1.95 mm | **fine with named fixes** (identical to −20000) |
| −31000 | 1.95 mm | **fine with named fixes** (identical to −20000) |

**The measured limit: every measure is within tolerance out to world z −16384, the edge of the 1 mm float32 band.**

- Past −16384 the float32 step doubles to 2 mm, and every measure from −20000 to −31000 comes out the same. Only the step size changes the results.
- The tolerances are those in #1645:
  - parked drift under 5 mm a minute;
  - no visible jitter with the camera 1.6 m away;
  - a slow walk moves every tick;
  - a driven car's lateral noise within 2× the control.
- The 2 mm band meets the parked-drift and slow-walk tolerances.
- **Jitter at 1.6 m:** with the camera still, the far frames are as steady as the control's. With the camera creeping, the character 1.6 m away jumps about 0.9 px every 2 mm of camera travel, where the control slides smoothly. That is borderline; under a pixel at normal camera speeds.
- **The driven car:**
  - the server's lateral noise is 0 everywhere;
  - the reconcile corrections reach up to 2.2× the control's (rms 1.97 mm against 0.89 mm at 80 m/s);
  - the f32 rounding of the position the server sends is 0.57 mm rms, against 0 at the control.
- Some changes are not covered by any tolerance but a player could feel them:
  - a slow walk is 18% slower;
  - one tick in nine of a slow stair climb makes no forward step;
  - a slow kerb climb takes 14% longer;
  - a wall 0.3 m from the camera jumps 3 px at a time as the camera creeps (see the shimmer table).

**Named fixes for −20000 to −31000.** The rebase design is #1679: int32-millimetre wire positions, zone-local physics and camera-relative rendering. Building the cut segments in that band is the owner's call. There are two options:

- **Accept the 2 mm band as measured.** Vehicles, boats, aircraft, parked cars, debris and rubble are unaffected there. The costs are a slower creep-walk and stutter in slow stair climbs.
- **Build the rebase first.** This is about 6 to 8 tickets.

Nothing changes for any coordinate past ±32768: that is still forbidden without the rebase.

## What was measured, and how

**The test island.** `packages/shared/src/world/precision-island.ts` is a flat 1300 m square `Land` with:
- two crossing 12 m roads;
- a 10-step stair (0.18 m rise, 0.3 m tread) up to a 1.8 m landing;
- a 0.15 m kerb;
- one destructible kit shop (16 × 12 × 8 m).

It is behind a switch and ships in no room:
- **Server:** `PRECISION_ISLAND=all`, or a list of z values, read only by `main.ts`. The island is a `Room` option (`precisionIslands`).
- **Client:** the Vite build reads `VITE_PRECISION_ISLAND` to draw it.
- `packages/server/src/precision-island.test.ts` checks that no layout (`CITY_WITH_BASE`, `CITY`, `MAINLAND`, the Miami test block) and no free or zombie `Room` built without the option contains it. It also checks that a `Room` with the option has exactly the island, with the stair landing at 1.8 m.

In game the islands sit at x −1500. The scripts set them down at x 0, so that only z, the coordinate under test, is far from the origin.

**The scripts.** None of them is part of any CI gate.

| Script | Run | Measures |
| --- | --- | --- |
| `packages/server/perf/precision.ts` | `pnpm --filter @game/server perf:precision` (about 3 min; `PRECISION_ONLY=walk,codec`, `PRECISION_JSON=<file>`) | codec, parked cars, driving, walking, stair, kerb, rubble, F-35B, jet ski |
| `e2e/perf/precision-debris.ts` | `packages/server/node_modules/.bin/tsx e2e/perf/precision-debris.ts` | client debris pile: settle, jitter, float32 drawing error |
| `e2e/perf/precision-shimmer.ts` | `packages/server/node_modules/.bin/tsx e2e/perf/precision-shimmer.ts` (`PRECISION_POSITIONS`, `PRECISION_TIERS`, `PRECISION_BACKENDS`) | the real game in headless Chromium: camera 1.6 m from the character and 0.3 m from a wall |

**How `perf:precision` runs:**
- A real `Room` holds the island alone and steps at 30 Hz.
- A client `Simulation` and `Predictor` run against it at 60 fps, through the real binary codec, with 75 ms of delay each way and a snapshot every 2 ticks.
- The same scripted inputs run at every position.
- "Reconcile jump" is the size of each correction the predictor makes when a snapshot arrives. A visible snapback would show as a large one.

## Results: server, prediction and codec (`perf:precision`)

| Measure | control (spawn, z 0) | z −15000 | z −20000 | z −27500 | z −31000 |
| --- | --- | --- | --- | --- | --- |
| Snapshot round trip, worst position error: player / car / pedestrian (mm) | 0.04 / 0.04 / 0.04 | 0.49 / 0.49 / 0.49 | 0.98 / 0.98 / 0.98 | 0.98 / 0.98 / 0.98 | 0.98 / 0.98 / 0.98 |
| Float32 step at the island centre, z (mm) | 0.0038 | 0.977 | 1.95 | 1.95 | 1.95 |
| Parked Cheetah: drift over 60 s (mm) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| Parked Cheetah: suspension jitter, height / pitch / roll peak-to-peak (mm, mrad) | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Parked Cheetah: rolled before resting (mm); at rest after (s) | 25.53; 1.60 | 25.53; 1.60 | 25.53; 1.60 | 25.53; 1.60 | 25.53; 1.60 |
| Parked compact (stands in for a motorbike): drift over 60 s (mm) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| Parked compact: suspension jitter peak-to-peak | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Parked compact: rolled before resting (mm); at rest after (s) | 25.53; 1.60 | 25.53; 1.60 | 25.53; 1.60 | 25.53; 1.60 | 25.53; 1.60 |
| Car 10 m/s east (lateral is z): lateral noise rms / peak, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 |
| Car 10 m/s east: reconcile jump max / rms (mm) | 1.77 / 0.82 | 1.77 / 0.82 | 1.77 / 0.82 | 1.77 / 0.82 | 1.77 / 0.82 |
| Car 10 m/s north (lateral is x): lateral noise, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 |
| Car 10 m/s north: reconcile jump max / rms (mm) | 1.77 / 0.82 | 2.93 / 1.01 | 3.91 / 1.44 | 3.91 / 1.44 | 3.91 / 1.44 |
| Car 30 m/s east: lateral noise, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 |
| Car 30 m/s east: reconcile jump max / rms (mm) | 1.89 / 0.42 | 1.89 / 0.42 | 1.89 / 0.42 | 1.89 / 0.42 | 1.89 / 0.42 |
| Car 30 m/s north: lateral noise, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 |
| Car 30 m/s north: reconcile jump max / rms (mm) | 1.89 / 0.42 | 2.93 / 0.69 | 1.95 / 1.05 | 1.95 / 1.05 | 1.95 / 1.05 |
| Car 80 m/s east: lateral noise, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 |
| Car 80 m/s east: reconcile jump max / rms (mm) | 1.56 / 0.88 | 1.56 / 0.88 | 1.56 / 0.88 | 1.56 / 0.88 | 1.56 / 0.88 |
| Car 80 m/s north: lateral noise, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 | 0 / 0; 0 / 0 |
| Car 80 m/s north: reconcile jump max / rms (mm) | 1.56 / 0.88 | 1.95 / 1.11 | 3.91 / 1.34 | 3.91 / 1.34 | 3.91 / 1.34 |
| Car 30 m/s, 0.5° off the road (x and z both change): lateral noise rms / peak, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0.28 / 0.97 | 0 / 0; 0.56 / 1.92 | 0 / 0; 0.56 / 1.92 | 0 / 0; 0.56 / 1.92 |
| Car 30 m/s, 0.5° off: reconcile jump max / rms (mm) | 1.89 / 0.42 | 1.89 / 0.51 | 2.01 / 0.57 | 2.01 / 0.57 | 2.01 / 0.57 |
| Car 80 m/s, 0.5° off: lateral noise, server; as sent (mm) | 0 / 0; 0 / 0 | 0 / 0; 0.28 / 0.97 | 0 / 0; 0.57 / 1.89 | 0 / 0; 0.57 / 1.89 | 0 / 0; 0.57 / 1.89 |
| Car 80 m/s, 0.5° off: reconcile jump max / rms (mm) | 1.53 / 0.89 | 1.81 / 1.06 | 2.48 / 1.97 | 2.48 / 1.97 | 2.48 / 1.97 |
| Walk 0.3 m/s north: ticks without moving / ticks | 0 / 299 | 0 / 299 | 0 / 299 | 0 / 299 | 0 / 299 |
| Walk 0.3 m/s north: speed (m/s); per-tick step (mm) | 0.285; 9.49 | 0.264; 8.79 | 0.234; 7.81 | 0.234; 7.81 | 0.234; 7.81 |
| Walk 0.3 m/s 10° east of north: ticks without moving / ticks | 0 / 299 | 0 / 299 | 0 / 299 | 0 / 299 | 0 / 299 |
| Walk 0.3 m/s 10° east of north: speed (m/s); heading walked (deg) | 0.288; 8.86 | 0.267; 9.56 | 0.239; 10.73 | 0.239; 10.73 | 0.239; 10.73 |
| Walks: reconcile jump max (mm) | 0 | 0 | 0 | 0 | 0 |
| Stair at 0.3 m/s: time to the top (s) | 29.43 | 29.90 | 29.97 | 29.97 | 29.97 |
| Stair at 0.3 m/s: ticks with no forward step (of them, not moving at all) | 0 of 884 (0) | 6 of 898 (0) | 97 of 900 (0) | 97 of 900 (0) | 97 of 900 (0) |
| Stair at 0.3 m/s: downward hops (largest, mm); reconcile jump max (mm) | 9 (0.35); 7.76 | 9 (0.61); 2.83 | 9 (0.38); 5.44 | 9 (0.38); 5.44 | 9 (0.38); 5.44 |
| Stair at a run: time (s); stalls; reconcile jump max (mm) | 1.50; 0 of 46; 2.34 | 1.57; 0 of 48; 0.14 | 1.50; 0 of 46; 4.94 | 1.50; 0 of 46; 4.94 | 1.50; 0 of 46; 4.94 |
| Kerb at 0.3 m/s: time (s); stalls; downward hops (largest, mm) | 3.97; 0 of 120; 0 | 4.30; 0 of 130; 1 (0.11) | 4.53; 0 of 137; 2 (1.36) | 4.53; 0 of 137; 2 (1.36) | 4.53; 0 of 137; 2 (1.36) |
| Kerb: reconcile jump max (mm) | 1.70 | 0 | 0 | 0 | 0 |
| Rubble (the shop brought down): pieces, heap top (m) | 67, 2.10 | 67, 2.10 | 66, 2.10 | 67, 2.10 | 67, 2.10 |
| Rubble: standing on the heap 7 s, drift / height peak-to-peak (mm) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Rubble: walking over it at 0.3 m/s, ticks without moving; reconcile max (mm) | 0 of 134; 0 | 0 of 134; 0.07 | 0 of 134; 0.11 | 0 of 134; 0 | 0 of 134; 0 |
| F-35B north at 125 m/s: lateral / height noise rms, per-tick step noise rms (mm) | 0 / 0.04, 0.56 | 0 / 0.04, 0.50 | 0 / 0.04, 0.54 | 0 / 0.04, 0.54 | 0 / 0.04, 0.54 |
| F-35B east at 125 m/s: same (mm) | 0 / 0.04, 0.56 | 0 / 0.04, 0.56 | 0 / 0.04, 0.56 | 0 / 0.04, 0.56 | 0 / 0.04, 0.56 |
| F-35B north from 200 m/s (slowing to its top speed): same (mm) | 0 / 10.73, 63.39 | 0 / 10.73, 63.40 | 0 / 10.73, 63.45 | 0 / 10.73, 63.45 | 0 / 10.73, 63.45 |
| Jet ski east, full throttle: speed (m/s), lateral noise rms (mm); reconcile max / rms (mm) | 36.0, 0; 0.02 / 0.01 | 36.0, 0; 0.02 / 0.01 | 36.0, 0; 0.02 / 0.01 | 36.0, 0; 0.02 / 0.01 | 36.0, 0; 0.02 / 0.01 |
| Jet ski north, full throttle: same | 36.0, 0; 0.12 / 0.08 | 36.0, 0; 0.98 / 0.62 | 36.0, 0; 1.95 / 1.41 | 36.0, 0; 1.95 / 1.41 | 36.0, 0; 1.95 / 1.41 |

The F-35B "from 200 m/s" rows show the same height and step noise at every position. That noise is the jet slowing down, not precision.

No run crashed into anything. The script counts crashes, and a crash would show as a snapback.

## Results: client debris (`precision-debris.ts`)

These are the three highest panels of the shop's street wall, broken into a 24-piece pile on the pavement. The client simulates each piece in doubles and draws it through a float32 instance matrix.

| Position | pieces | asleep after 12 s | last to settle (s) | jitter once asleep (mm) | drawn (float32) vs simulated, worst (mm) | rest positions |
| --- | --- | --- | --- | --- | --- | --- |
| control (z 0) | 24 | 24 | 4.00 | 0.000 | 0.002 | identical at every position |
| z −15000 | 24 | 24 | 4.00 | 0.000 | 0.486 | |
| z −20000 | 24 | 24 | 4.00 | 0.000 | 0.974 | |
| z −27500 | 24 | 24 | 4.00 | 0.000 | 0.974 | |
| z −31000 | 24 | 24 | 4.00 | 0.000 | 0.974 | |

## Results: the client's view (`precision-shimmer.ts`)

**Setup:**
- The real game, the client from Vite and a real server, in headless Chromium with software WebGL2 (SwiftShader), 960 × 540.
- The player stands 1 m west of the shop's west wall. Both views look east, so z (the far coordinate) runs across the screen.
- **character:** the camera 1.6 m from the player.
- **wall:** the camera 0.3 m from the wall.

**Two tests per view:**
- **Still:** the camera held for 10 live frames (idle animation, shadow map). The mean grey-level difference between consecutive frames, and the share of pixels that changed by more than 8.
- **Pan:** photo mode (the world frozen), with the camera moved 0.5 mm north each frame for 16 frames. Each frame's shift against the last is measured by cross-correlation, in pixels.
- A float32 view near 20 km would move world-space geometry in 2 mm jumps. In this test that shows as frames alternating between about 0 and twice the smooth slide.

Frames are in `/mnt/project-files/miami-island/precision/`: `<position>-<tier>-webgl-<view>-still0/1.png` and `-pan0..3.png`. The raw numbers are in `shimmer-low.json` and `shimmer-high.json`, with logs beside them.

| Position | view | still: mean difference (grey levels) / pixels changed | pan: slide per 0.5 mm, mean / sd / smallest-largest (px) | pan, the character's body alone (px) | what the pan shows |
| --- | --- | --- | --- | --- | --- |
| control (z 0) | character 1.6 m | 0.412 / 0.91% | 0.10 / 0.01 / 0.07-0.11 | 0.09 / 0.02 / 0.06-0.13 | smooth |
| control (z 0) | wall 0.3 m | 0.000 / 0.00% | 0.83 / 0.03 / 0.80-0.87 | | smooth |
| z −15000 | character 1.6 m | 0.981 / 2.25% | 0.11 / 0.12 / 0.00-0.26 | 0.13 / 0.14 / 0.00-0.37 | a jump every 1 mm |
| z −15000 | wall 0.3 m | 0.000 / 0.00% | 0.76 / 0.77 / 0.00-1.59 | | 1.5 px jump every 1 mm |
| z −20000 | character 1.6 m | 0.403 / 0.89% | 0.19 / 0.33 / 0.00-0.77 | 0.21 / 0.38 / 0.00-0.90 | 0.8-0.9 px jump every 2 mm |
| z −20000 | wall 0.3 m | 0.000 / 0.00% | 0.76 / 1.31 / 0.00-3.04 | | 3.0 px jump every 2 mm |
| z −27500 | character 1.6 m | 0.638 / 1.60% | 0.18 / 0.32 / 0.00-0.76 | 0.20 / 0.35 / 0.00-0.84 | 0.8 px jump every 2 mm |
| z −27500 | wall 0.3 m | 0.000 / 0.00% | 0.76 / 1.31 / 0.00-3.04 | | 3.0 px jump every 2 mm |
| z −31000 | character 1.6 m | 0.855 / 1.97% | 0.17 / 0.30 / 0.00-0.69 | 0.20 / 0.35 / 0.00-0.83 | 0.8 px jump every 2 mm |
| z −31000 | wall 0.3 m | 0.000 / 0.00% | 0.76 / 1.31 / 0.00-3.04 | | 3.0 px jump every 2 mm |

**High tier** was run at the control and at −20000 only, with fewer frames (4 still, 8 pan steps). On SwiftShader it takes about 17 s a frame.

| Position | view | still: mean difference / pixels changed | pan: slide per 0.5 mm, mean / sd / smallest-largest (px) | pan, the body alone (px) | what the pan shows |
| --- | --- | --- | --- | --- | --- |
| control (z 0) | character 1.6 m | 5.224 / 6.02% | 0.11 / 0.01 / 0.10-0.11 | 0.07 / 0.01 / 0.05-0.07 | smooth |
| control (z 0) | wall 0.3 m | 0.000 / 0.00% | 0.80 / 0.03 / 0.77-0.83 | | smooth |
| z −20000 | character 1.6 m | 0.400 / 1.09% | 0.16 / 0.27 / 0.00-0.65 | 0.17 / 0.31 / 0.00-0.71 | 0.7 px jump every 2 mm |
| z −20000 | wall 0.3 m | 0.000 / 0.00% | 0.76 / 1.32 / 0.00-3.05 | | 3.0 px jump every 2 mm |

At High the frames are about 17 s apart in real time, so the character's idle animation moves further between still frames. That is why the control's still difference is the larger one. High and Low step the same way.

Reading the table:
- Both tables use the WebGL2 backend (`backend "webgl2"` reported by the game). Photo mode froze the world at every position.
- **Still (camera held):** the wall's frames are identical at every position, so nothing far away shimmers on its own. The character's frames differ only by its idle animation. Across repeated runs that difference ranges from 0.41 to 0.98 grey levels at the control too, so the far positions are no different.
- **Pan (camera moving):** at the control, each 0.5 mm of camera travel slides the image evenly. From −20000 the image holds still for three steps and jumps on the fourth: the whole scene steps on a 2 mm grid. At −15000 it is the 1 mm grid, which Miami's core already has.
- **The character's body** jumps about 0.85 px per 2 mm at 1.6 m. Its smooth slide at the control would add up to only 0.36 px over 2 mm, and that difference was not explained here.
- The minimap, a second canvas, stays visible in a corner. It does not move with the camera, so it pulls the whole-frame slides slightly towards 0. The body column leaves it out.
- **What a player would see:** a camera following a walking player moves about 57 mm a frame, so a 2 mm grid is an unevenness under a pixel at 1.6 m. Close to a wall with the camera creeping (a slow walk, the camera settling), the wall moves in 3 px steps.

## Why: the mechanisms

- **The codec.** Players, vehicles and pedestrians cross the wire as float32. The round-trip error is half a float32 step: 0.49 mm in the 1 mm band, 0.98 mm in the 2 mm band.
- **Parked cars.** A car's x and z are doubles on the server; only y is rounded to float32. A car at rest stays where it is at any distance. The 25.53 mm roll after the knock is the same everywhere.
- **Driving.** The server's car keeps doubles, so it drives straight everywhere.
  - What is sent is rounded to float32. A car going 0.5° off a road axis therefore wobbles up to one step sideways in the snapshots (0.97 mm, then 1.9 mm).
  - The client replays its inputs from that rounded state, so its corrections grow from about 1.8 mm to about 3.9 mm.
  - All of this is under 4 mm, and no snapback reaches a centimetre.
- **Walking.** The player's position is rounded to float32 every step (`snapPlayerToWire`). Rapier's character controller works in float32 too.
  - Each tick's step comes out as a whole number of float32 steps, rounded down:
    - 9.49 mm at the control;
    - 8.79 mm (9 × 0.977) at −15000;
    - 7.81 mm (4 × 1.95) past −16384.
  - So the slowest walk keeps moving every tick, but loses up to one step a tick: −18% at 0.3 m/s.
  - At a normal walk (about 110 mm a tick) the same loss is under 2%.
  - The same rounding bends a slow diagonal walk towards the axis that is not far from the origin: 10.7° walked for 10° asked.
- **Stairs and kerbs.** A slow climb splits each tick's move into a step up and a step forward.
  - The forward part is small enough that one tick in nine rounds to no forward step in the 2 mm band. The player still moves up that tick, so no tick is frozen.
  - Climbing at a run is unaffected.
- **Debris and rubble.**
  - The client's debris integrates in doubles. Only its drawing is float32, off by at most half a step (0.97 mm).
  - Server rubble is static colliders, and standing on it is still.
- **Aircraft and boats.** They move centimetres to metres a tick. Their noise is the same at every position.
- **Drawing.**
  - three r187's node materials build each object's model-view matrix in the vertex shader, as `cameraViewMatrix × modelWorldMatrix`, in float32 (`mediumpModelViewMatrix` in `nodes/accessors/ModelNode.js`). The WebGPURenderer uses them on both of its backends.
  - So every vertex the game draws goes through world space in float32, near ±20000. The view matrix's translation and the vertex's world position are both rounded to the float32 grid (1 mm, then 2 mm) before they cancel.
  - The shimmer table shows the result. As the camera moves, the wall and the character's body alike stay put, then jump a whole grid step together.
  - At 0.3 m a 2 mm jump is 3.0 px on a 960 px frame. At 1.6 m the body jumps about 0.9 px.
  - With the camera held still nothing moves. The wall's still frames are identical at every position, and the character's still frames differ no more than at the control (only its idle animation moves).
  - The kit, the ground and the roads also bake world-space vertices, and instanced batches carry world positions in float32 instance matrices. Those keep the rounding even once the matrix is computed on the CPU.
  - three offers `renderer.highPrecision` (the model-view matrix computed in doubles on the CPU). The game does not set it, and it was not tried here. It fixes only meshes whose vertices are local to a nearby origin; the rebase (#1679) lists the rest.

## Limits: what could not be measured here

- **WebGPU.** Headless Chromium offers a WebGPU adapter (SwiftShader's) only with `--enable-unsafe-webgpu`. With it the game starts on the WebGPU backend, but every WebGPU canvas reads back blank in this container, by screenshot and by `drawImage`. A minimal page that only clears to a colour reads back blank too. So the WebGPU frames could not be measured here.
  - The geometry maths is the same on both backends: a float32 model-view times float32 vertices.
  - The WebGL2 result stands for both, but that is an inference, not a measurement.
- **High at every position.** At about 17 s a frame on SwiftShader, High was measured at the control and at −20000 only. −27500 and −31000 are in the same 2 mm band, and at Low they measure the same as −20000.
- **A motorbike.** The game has none. The compact car (car class 3) stands in for the issue's parked motorbike.
- **An aircraft at 200 m/s.** Nothing in the game flies that fast; the F-35B tops out at 125 m/s. It was measured level at 125 m/s, and from 200 m/s while slowing to 125.
- **A real GPU.** SwiftShader does its vertex maths in IEEE float32 on the CPU. Real GPUs also use float32 there but may round differently (fused multiply-adds, reordered sums), so the stepping on hardware could differ by a step. Rerun `precision-shimmer.ts` on a real GPU to check.
- **Camera at 25 km.** The positions −20000 and −27500 bracket it, and both are in the same 2 mm band.

## Next

- The owner decides between building the cut segments in the 2 mm band as measured, and building the rebase first (#1679).
- Rerun the three scripts after any change to physics, the codec or how the kit draws. Every row of the far columns should match the control once the rebase lands.
