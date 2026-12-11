# Rebuild plan

As of 2026-11-29. Status: draft for review. No game code has been written.

Read `docs/HANDOFF.md` first. This plan covers how to build the game it describes, in what order, and what could stop us.

## Decisions already made

- **Destruction:** buildings are pre-fractured into structural chunks. The server owns which chunks are intact, damaged or down. Falling debris is simulated on each client from a seed, not synced over the network.
- **Buildings:** made from a modular kit of real PBR pieces (facades, windows, floor slabs, columns, roofs) and assembled from layout data. This is allowed under the "no procedural boxes" rule because every piece is a real model with real materials.
- **Assets:** keep everything in `assets/`. For anything we lack, use free and open assets from online (CC0 first, CC BY next) and record each one in `CREDITS.md`.
- **Name:** the game will be renamed. Keep the name out of code identifiers, package names and URLs, and put it in a single config string.

## Stack

| Layer | Choice | Why | Rejected alternative |
| --- | --- | --- | --- |
| Language | TypeScript everywhere (client, server, shared) | One simulation codebase runs on both sides. Types catch sync bugs between snapshot writer and reader. | Plain JS, like the old game. It's faster to start but harder to keep client and server in step. |
| Renderer | Three.js `WebGPURenderer` with its built-in WebGL2 fallback, using TSL node materials and node post-processing | Largest ecosystem, glTF, KTX2 and meshopt loaders are first-class, and the old game is Three.js so its gameplay ports cleanly. WebGPU covers recent Chrome, Edge and Safari (macOS and iOS 26); the same node materials fall back to WebGL2 elsewhere. | **Babylon.js.** It has more built in (rendering pipeline, Havok physics, a scene inspector) and is a fair choice. We reject it for the bigger bundle, the fact that we would port 50k lines of Three.js-shaped gameplay code, and our existing Three.js knowledge. **Plain `WebGLRenderer` plus the pmndrs `postprocessing` library** is the fallback plan if the WebGPU path fails the slice (see Risks). |
| Build | Vite (client), `tsx` or `esbuild` for the server, pnpm workspaces | Fast dev server, good asset hashing, simple code splitting by district. | Webpack. Slower and more configuration for no gain here. |
| Physics | Rapier (`@dimforge/rapier3d-compat`, WASM) on the client and server | Character controller, ray and shape casts against the static city, vehicle colliders, and rigid bodies for client debris. Fast and maintained. | Cannon-es (slower, unmaintained). Ammo.js (heavy, awkward API). Havok WASM (good, but its license and size suit Babylon better). |
| Vehicle handling | Port the old game's hand-tuned handling functions (`rover.js`, `airframe.js`, `jet.js`, `tank.js`, boat code), using Rapier only for contacts and ground queries | Its handling is proven and cheap on the server. A full Rapier raycast-vehicle per car per tick costs more CPU. | Rapier `DynamicRayCastVehicleController` for everything. We may use it on the client for suspension feel only. |
| Networking | Node 22 + `ws` WebSockets; binary snapshots with quantised fields, delta against the last acknowledged snapshot, and interest culling by distance | The old game sends full JSON snapshots at 15 Hz through deflate. Binary deltas cut both bytes and the CPU cost of `JSON.stringify` plus deflate, which matters on 0.5 CPU. | WebRTC data channels or WebTransport. Lower latency on lossy links, but much more server setup, and WebTransport isn't on Render. Revisit after the slice if needed. |
| Server sim rate | 30 Hz simulation, 15 Hz snapshots (the old game's proven rate), one fixed-step loop on a deadline timer (not 8 ms polling) | Matches the proven old timing, and fixes HANDOFF issues #469 to #475 by design. | 60 Hz. It doubles CPU for little visible gain with prediction in place. |
| Asset pipeline | `gltf-transform` script: KTX2 (UASTC for normals, ETC1S for colour), meshopt geometry, generated LODs (`meshoptimizer` simplify), texture size caps per quality tier, and per-district manifests | Cuts download size and GPU memory. Our models are PNG and JPEG today, which unpack to full-size RGBA on the GPU. | Draco. Meshopt decodes faster and supports animation and morph compression. |
| Lighting | Physical sky (Three.js `SkyMesh`) driving the sun, an HDRI-based environment blended across the day, cascaded shadow maps, baked light probes and lightmaps for static interiors, and pooled practical lights at night | This is the realistic look the browser can afford. | Fully dynamic GI. Not reachable in a browser at our frame-rate target. |
| Post-processing | Filmic (AgX or ACES) tone mapping, GTAO, bloom, colour grading LUT, TAA or SMAA by tier | Matches the HANDOFF targets. | |
| Hosting | Render: the game server as a web service (0.5 CPU / 512 MB). Client build and all assets as a Render static site on Render's CDN, with long-lived hashed URLs | The old server streamed every asset through the same 0.5 CPU process that ran the game. A CDN takes that load off it completely. | Serving assets from the game server, as before. |
| Tests | Vitest for shared and server logic, Playwright for end-to-end with two real browser clients, and a Playwright performance check that records frame time and memory | Fits the rules in KICKOFF. | |

## Architecture

```
packages/
  shared/    simulation: movement, vehicles, weapons, damage, destruction state, rules. Pure TS, no DOM, no Three.js.
  server/    rooms, the tick loop, networking, persistence. Imports shared.
  client/    rendering, audio, input, UI, prediction. Imports shared.
  assets/    pipeline scripts, source-to-built manifests. Raw assets stay in /assets.
tools/       perf harness, bot clients, asset audit
```

**Shared simulation.** Every rule that affects gameplay lives in `packages/shared` and runs on the server. The client runs the same code only to predict the local player and the vehicle they're driving. Anything else on the client is presentation.

**State sync** (ported from the old game, which works):

1. The client samples input at a fixed 30 Hz, stamps each command with a sequence number, applies it locally, and sends it.
2. The server applies inputs in order and catches up on a backlog instead of dropping it (HANDOFF #470). It acknowledges the last applied sequence in each snapshot.
3. On each snapshot, the client resets to the server's state for itself, replays the unacknowledged inputs, and blends any remaining error out over about 100 ms, so it never visibly snaps.
4. Other players, NPCs and vehicles render about 100 ms in the past, interpolated between snapshots, with short extrapolation if a snapshot is late.
5. Late joiners get a full baseline: world state, destruction state, fires and wreck positions. After that they receive deltas.
6. Interest culling: each player gets full detail within about 150 m, a reduced rate beyond that, and nothing for interiors they aren't in.

**Destruction model.** Each building is a set of chunks with health and support links, authored once per kit piece.
- The server tracks chunk health, applies damage from shots, explosions and vehicles, and runs a cheap support check (a chunk with no path to the ground falls). It broadcasts events such as `{building, chunks lost, seed, tick}`.
- Each client turns an event into a collapse. It swaps the intact building mesh for its pre-fractured pieces, simulates them in Rapier from the seed, then settles them into static rubble that players can walk on. This copies the old game's approach (`tower-collapse-sim.js` is seeded so every client sees the same fall), but Rapier isn't bit-exact across machines, so different players may see small differences in where bricks land.
- Rubble collision for gameplay comes from a coarse server-side shape per collapsed chunk group, so players stand on the same ground everywhere.
- Small props (glass, posts, hydrants, trees) are cheap state flags with client effects.
- Fire is a server-side grid over burnable chunks, as in the old `district-fire.js`.

**Asset loading and unloading.**
- The world is split into cells (about 64 m). Each cell has a manifest of models, LODs and texture sets.
- Cells stream in by distance and direction of travel, with three LOD levels plus an impostor for distant buildings. The skyline beyond the bay is a baked backdrop.
- Every loaded object is owned by a cell. Unloading a cell disposes its geometry, textures, materials, audio buffers and listeners through one `dispose()` path, and a debug counter checks that GPU resources return to baseline.
- Repeated items (palms, street lamps, cars, pedestrians, kit pieces) use instanced or batched meshes to keep draw calls under budget.

## Budgets

| Budget | Medium (laptop, integrated GPU) | Low (phone) |
| --- | --- | --- |
| Frame time | 16.7 ms (60 fps), p95 under 20 ms | 33 ms (30 fps) |
| Draw calls | under 800 | under 300 |
| Triangles on screen | under 3 M | under 800 k |
| Texture memory | under 600 MB | under 250 MB |
| Slice first download | under 15 MB (about 10 s at 25 Mbit/s with parsing) | same, with Low textures |
| Memory over 30 min | flat: JS heap and GPU resources within 5 % of the 5-minute mark | same |

**Low draw calls are shared: keep main under 270 at the perf spawn**, so the next feature has room under the 300 budget. Every PR that touches the client gets a "Draw calls" report (`.github/workflows/draw-calls.yml`): Low's total against main's, and draws per scene group in the view and shadow passes. What keeps Low down, and what new content should use:

- **Shadows:** the shadow pass ignores materials, so a static group casts through one merged, position-only `shadowProxy` (`client/src/shadow-casters.ts`) instead of a mesh per material. On Low the sun's shadow box leads the view (`shadowLead`), props cast no shadows (`propShadows`), and people out of view cast none (`offscreenCharacterShadows`). Drivers never cast, since the car's shadow covers them.
- **Triangles on Low:** traffic doesn't get to move the count. Low draws at most `maxCars` cars (the nearest in view, with any car a player sits in kept), at `carLod` 2, and palms only within `palmRange` and in view. The perf check counts the world with traffic hidden (`__game.hideTraffic`) and adds `__game.trafficWorst()`, the capped cars and people at their heaviest model in both passes: 498k + 196k = 694k at PR time, against 800k.
- **Triangles from the water and the air:** the whole bay is in view there, so small instanced or merged dressing (plant beds, garden foliage, dock cleats and ladders, the base's watchtowers) is hidden past a detail range (`SmallFeatureCull.addRange`, ranges in `DETAIL` in `client/src/main.ts`, times the tier's `detailScale`: Low 1, Medium 1.5, High off). `perf/slice.spec.ts` counts Low from four far views (`VIEWS`: off the city, the north drop-off, a jetpack over the spawn, a helicopter over the bay) against the same 800k. The north drop-off read 1.19M before (main pass; the sun's shadow box is only 80 m across and cost ~6k there), ~640k after.
- **Triangles at Lantern Point's street level:** `VIEWS` also holds six street spots there (Low read 1.3-1.9M before, ~580-715k after). Instanced models (`interior-kit.ts instanceModel`) are frustum-culled by their bounds; dock cleats and ladders are instanced per 20 m square. On Low: a mansion's interior is range-culled (Palazzo Mare's to 10 m from outside its walls, 24 m inside; Casa Luma's glass rooms 24 m) and drawn at LOD1, the crystal chandeliers become lighter models, boxwood and clipped hedges go to plain boxes past 35 m with coarser balls, palms past 60 m are `marina-palm-distant` (12% of the fronds), and the SS Minnow draws its sloppy far LOD (`tools/assets/src/sloppy-lod.ts`, 28k against 57k) past 35 m (Medium 70 m, High 110 m). Still heavy there: the palazzo's shadow proxy (~86k), reef fish near the marina (~145k, no LODs) and ~340 draws beside the palazzo.
- **Small features:** on Low a mesh under `minFeatureSize` (bounding radius over distance) isn't drawn in any pass (`client/src/small-cull.ts`). Merge small props into larger meshes or instances if they must read from far away.
- **First download (Medium under 15 MB, keep 1 MB spare):** anything far from the spawn loads when it comes within drawing range, not at start. Kit surfaces marked `lazy` in `kit/kit-view.ts` (the marina's deck and piling textures) download on `Kit.wake`, and boats, car styles and clip sets load on first sight. The server sends the build's Brotli copy of the bundle (`.br`, written by the client build).
- **Big new places** get a draw budget before they're built. The casino resort (PR #153): at most 25 Low draws seen from the mainland (a far-LOD shell past about 60 m, one emissive signage mesh) and under 60 up close.

Server: at 0.5 CPU a 30 Hz tick has 33 ms of wall time but only about 16 ms of CPU. Target a mean tick under 4 ms and p99 under 8 ms with 16 bot players, leaving room for snapshots, GC and Node itself. Memory: one Node process for all rooms, stepped by one scheduler with staggered snapshots. Not worker threads: at 0.5 CPU a worker adds no CPU and costs 30 to 50 MB. Measured 2026-11-30, a room costs about 20 MB of RSS and CPU is the limit, about 2 to 3 rooms of 10 players per instance (see `docs/ONLINE.md`).

### What the kept assets cost today

Audited from `assets/models` (49 GLB files, 70 MB):

- Characters are 7k to 10k triangles and about 0.8 MB each. That's fine for LOD0. The three player scans (21k to 56k triangles) need LODs.
- `ss-minnow-iii.glb` (186k triangles, 30 textures, 11 MB) and `simple-tank.glb` (56k triangles, 30 textures, 13 MB) need simplification and texture atlasing. They are the worst offenders.
- Every texture is PNG, JPEG or WebP. KTX2 should cut GPU memory several times over. (Dec 2026: the tiling material sets now build as KTX2 ETC1S, about 90% less GPU memory for them. Model textures followed: the ~190 large ones that don't grow as ETC1S are KTX2, encodes cached in `assets/ktx2-cache`; the many small or smooth ones stay WebP, where ETC1S's fixed cost would break the 15 MB first download.)
- **No character has a locomotion set.** Only `nathan-animated-003.glb` carries one clip. We need walk, run, sprint, crouch, prone, swim, drive and climb animations, retargeted to the Rocketbox skeleton. First choice is the animations in Microsoft's Rocketbox repository (MIT). The next option is Quaternius' Universal Animation Library (CC0). Mixamo is free to use in games, but its terms forbid redistributing the raw files, which matters if this repository is public.
- `marina-palm.glb` has no recorded source or license. We will keep using it as the rules say, but it must be confirmed before the game is public.

## Free asset sources for what we lack

| Need | First source | License | Notes |
| --- | --- | --- | --- |
| PBR materials (concrete, stucco, glass, asphalt, sand, wood, metal) | ambientCG, Poly Haven | CC0 | These texture the building kit and the ground. |
| HDRI skies (day, dusk, night) | Poly Haven | CC0 | |
| Props (benches, lamps, bins, furniture, plants) | Poly Haven models, then Sketchfab CC BY | CC0 / CC BY | Realism bar: no stylised low-poly packs (Kenney and Quaternius models are stylised, so use them only as placeholders). |
| Building kit pieces | Sketchfab CC BY modular facade kits, otherwise authored in Blender from simple shapes with ambientCG materials | CC BY / ours | The hardest gap. See Risks. |
| Traffic cars, police car, van, fire engine | Sketchfab CC BY | CC BY | We keep the Cheetah supercar. |
| Animations | Rocketbox repository, Quaternius UAL | MIT / CC0 | See above. |
| Water | Three.js water shader, or a WebGPU FFT ocean | MIT | Code, not an asset. |

Quixel Megascans and Fab assets are licensed for engine use only (Unreal), so they can't ship in a web game. Avoid them.

## Milestones

Each milestone ends with tests passing, the performance check run, and a playable build on Render.

**M0. Foundation** (no gameplay yet)
Workspace, TypeScript, Vite, Vitest, Playwright, CI on GitHub Actions, the asset pipeline with an audit report, a Render web service and static site with deploys, and the quality-tier framework.

**M1. Vertical slice: one Brickell block**
- One block of the mainland grid: the Mangle Café corner, two avenues, sidewalks, about six kit-built buildings, street lamps, palms and traffic lights.
- Walking with a scanned character and blended locomotion (no foot sliding), plus the Cheetah supercar with suspension, weight transfer and engine audio.
- A day-to-night cycle with sky, IBL, soft shadows, lit windows and street lights at night. Post-processing on Medium.
- Two players in sync with prediction and reconciliation, tested at 150 ms simulated latency.
- **One destructible building:** shoot or ram a corner until it gives way, it collapses, and both players see it and can walk on the rubble.
- The performance check on a mid-range laptop and a phone (see the go or no-go check below).

**M2. Brickell mainland**
The whole downtown grid with streaming, towers with LOD and impostors, interiors for the hero towers, pedestrians with scanned bodies and routines, traffic on signals, weapons (carbine, sidearm, rifle, melee), health, ragdolls, gore, explosions, vehicle damage, police heat, the economy, and the bank robbery.

**M3. Water, the causeway and Harbor Key**
The bay water, swimming and diving, boats with wakes, the causeway drawbridge, the Harbor Key avenue and beach, the market and fuel station, the beach club, and the sports and skate mini games. Marine life.

*Harbor Key beach and courts polish (the user's asks, 2026-11-30):*
- **Beach look.** Sand instead of paving (ambientCG Ground093C, toned warm), a dune ridge over the seawall's collider that slopes wet into the water with the foam on its waterline, dune grass, palms, and rows of sunbeds with umbrellas (colliders shared with the server). Next step if wanted: walking down into the surf, which needs a wading mode in the shared sim instead of the seawall vault.
- **Basketball quality.** Players dribble with the ball bouncing in sync with the hand (in-place mocap), shoot with a real jump-shot and set-shot motion, pass with a chest pass, and the ball reads right off the rim, backboard and floor (spin, damping, a proper bounce sound).
- **Two a side, passing and dunks (done).** Each side is two slots: players first, court regulars (Maya and Andre for Tide, Nico and Lena for Sunset) in the rest. R (or PASS on touch) passes to your teammate, or calls for it back from your regular; a regular feeds a player on their side, and two regulars swing it and drive. A shot from within 1.85 m in front of the rim is a dunk, ported from the old game (same window and miss rule), drawn with CMU's lay-up mocap and an extra lift so the hand gets over the rim. Honest limit: there's no free dunk mocap (CMU has none, Mixamo is off limits), so the dunk is a lay-up jump raised about 0.8 m, which reads as an arcade dunk. Next if wanted: defenders who can intercept a pass, and players guarding each other.

**Drawbridges (M3/M4, the user's spec, 2026-11-30).** The causeway and the Lantern Bridge are elevated bascule bridges that really open:
- **Elevated decks** (built, `shared/bridge.ts`). The road climbs at up to 8.5% to 2.55 m above street level (3.45 m above the water), with eased feet and crests. Closed, they clear 2.75 m: the jet ski, speedboat and RIB pass under, but the cruiser (3.6 m air draft) needs the span open. Piers stand in the water with the channel kept clear, and parapets run along the deck. Walkers, peds, traffic and cars follow the deck height. Boats are stopped by a bridge only where their air draft is taller than the clearance above them.
- **Cars leave the ground.** Vehicles get vertical speed. A car that crests faster than the ground falls away flies ballistically (no grip, no steering) and lands with a pitch kick, taking damage on a hard landing. This is on the wire (vehicle vertical speed) and predicted like the rest of the drive.
- **The bascule** (built, `shared/bridge.ts` `LeafPhase`/`stepBridge`). Each bridge has an 18 m opening at mid-span with two 9 m leaves that open to 20 degrees; the cruiser fits through the middle. The cycle is server-authoritative and per room (`Simulation.bridgeStates`, in the snapshot as phase and age): warning with gates and flashing lights (5 s), raising (8 s), open (14 s, held while a tall boat is in the opening), lowering (8 s), gates up (3 s). It runs every 150 s, the two bridges staggered by 75 s, and early for the cruiser at the opening. The angle is a pure function of phase and tick, so prediction matches. Cars carry the leaf's climb off its tip and fly (a hard landing is a crash), or drop into the gap and sink. Traffic and pedestrians wait at the gates; walkers can't step off a raised leaf. The gate arms are visual only, so players can run them and jump. Left for later: an airborne car's collision box stays at road height, and officers and zombies on foot ignore the gates.
- **Layout.** Lantern Point and East Quay move 18 m north so the Lantern Bridge has room for 8% ramps (agreed with the mainland lane; one PR moves every dependent coordinate).
- **Order.** (1) the island shift; (2) elevated decks with car flight and landing; (3) the opening spans, gates, lights and stopping traffic; (4) a seated rider on open boats.

**M4. Lantern Point and East Quay**
The estates with safes, the marina and yacht club, the superyacht, the jetty and high dive, the reef dive and spearfishing, and pier fishing.

*Lantern Point dressing (follow-ups; the estate grounds landed in #96):*
- **Mansion facade and architecture pass.** Palazzo Mare, Casa Luma, the Lantern Yacht Club and its service garage should read as real waterfront estates, not kit boxes. That means Mediterranean and Miami-modern detailing:
  - real roof forms (hipped clay-tile roofs, flat roofs with parapets and roof terraces)
  - Palazzo Mare's stepped upper floors
  - balconies with balustrades, loggias and colonnades
  - deep window reveals with shutters and mullions, cornices, and stone or stucco trims
  - night lighting: warm window glow, uplit facades and garden lamps

  Build it with the modular kit (new kit pieces and estate plans in `tools/assets/kit.ts` and `client/kit`) or CC0/CC BY assets recorded in `CREDITS.md`, never hand-built one-off models. It keeps the layout footprints and colliders, so the heists' doors and the grounds don't move, and stays within the draw-call and memory budgets on every tier.
- Timber decking on the East Quay ramp, spine, fingers and jetty. The finger rects stay as they are.
- The ferry slip, and the west market piers.

*Gear and diving (player asks, 2026-11-30):*
- **Gear** (`shared/gear.ts`, `server/gear.ts`) is the general per-player item system for things you buy once, keep, and wear or take off. The market's goods are separate: they are used up. Ownership is an unlock, so it sits behind one interface (`GearLocker`, in memory today) that O2 accounts will back. What's worn rides in the snapshot. New wearables (wetsuit, fins, a dive light, a parachute) go in `GEAR` and need no new wire messages.
- **Scuba set** ($300 at the East Quay rental desk on the jetty head, shown on the map as Dive & boat rentals). Worn in the water, the tank breathes, so air never runs down. The tank and mask are drawn on whoever wears one. U or the HUD switch puts it on or takes it off.
- **Speargun** in the diver's hand, with a kick on firing, a reload where the band is pulled back, and shafts in flight (#136).
- Later: fins (faster swimming), a dive light for night dives, and a wetsuit look.

*Birds (player ask, 2026-11-30):*
- Seagulls (and pelicans and pigeons by the quays) flocking over the bay, the beaches and the docks. They perch on railings, lamp posts and roofs, and scatter at gunfire or anyone running close.
- Shootable: a hit bursts the bird in a pop of feathers and a little blood. Match the gore style of the damage and gore work.
- Gull calls as positional audio near the water (CC0 recordings in `CREDITS.md`), with louder squabbles around a flock.
- Server-light, like the reef fish: flocks are posed from the tick and a seed, and never simulated or streamed per bird. The server keeps only which birds are down (they come back after a while) and validates hits by rewinding to the shooter's view tick. State is per room. On Low there are fewer birds, drawn as one instanced mesh with no shadows.

**M5. The military island and carrier**
The base, guards, the tank, helicopters with the cargo hook, jets with energy-based flight, the carrier deck, the rocket launcher and flamethrower, and fire spreading.

**M5a. Drones** (the owner's ask, 2026-12-02; built in one PR on branch `drones`: camera drone on J, bomb drone on K)
Two flyable drones and a way to shoot them down. Both are flown from a handheld remote while the pilot's body stays where it is.

1. **Camera drone.** A consumer quadcopter in the style of a DJI Phantom, generic and unbranded (no DJI name, logo or livery). J deploys it from the player's hands and starts flying it; J again or Escape flies the view back to the body (the drone lands where it is and can be picked up, or comes home if the signal is lost). The screen switches to the drone's camera with a simple OSD: altitude, distance from the pilot, battery, signal bars and a horizon line. Range about 150 m (the feed is clean to 90 m, then fades into static until the link is lost at 150 m and it lets itself down; the bomb drone reaches 200 m and drops) and about 4 minutes of battery; either running out lands it. Flight is stabilised and easy: W/S/A/D move, mouse yaws and tilts the gimbal, Space climbs, C descends, about 13 m/s top speed, weighted like a small helicopter (it spools up and drifts on after the stick is let go). The point is scouting: you see what's around you from above.
2. **Bomb drone.** A military FPV quad with a charge strapped under it, flown the same way (K deploys it) but faster (about 26 m/s) and livelier than the camera drone but still with momentum (tilt-limited acceleration, drift), with a wider, rougher FPV feed. Fire detonates it, or it goes off on hitting something above a set speed. The blast goes through the existing explosion and damage pipeline (the C4 blast in `server/charges.ts`, building chunks, car dents and throws, ragdolls, wanted level when police are on), so it hits exactly as hard as a C4 brick.
3. **Shooting drones down.** Any gun, the shotgun best, can hit a drone (a small sphere hit volume traced at the shooter's view tick, like birds and aircraft). A hit drone loses lift: it spins, smokes, falls, crashes and breaks into seeded client-only pieces (the aircraft breakup code, scaled down). A shot bomb drone sets its charge off where it is hit, so killing one over its target still hurts. Rockets, the Stinger and the Black Hawk door guns hit them too; homing missiles can't lock something that small.
4. **The pilot while flying.** The body stands holding the remote in both hands (a held pose with the remote model in `HOLDS`), visible to everyone, and can be shot, run over or robbed. Taking damage, getting in a car or getting knocked down drops the link and the drone lands (camera) or falls (bomb drone). Other players see the drone, hear its rotor whine (a positional loop with doppler) and see the pilot with the remote.

**How it is built.**
- Server-authoritative. A drone is a small room-owned entity (`server/drones.ts`, owned by `Combat` like charges) driven by its pilot's input: while flying, the pilot's `InputCommand` steers the drone instead of the body, so no new input message is needed, only a flag that says which one the input drives. The client predicts its own drone like it predicts its car, and everyone else's drones are interpolated. Drones collide with buildings and the ground through physics raycasts, not Rapier bodies, so they cost almost nothing per tick. Per-room cap, sized from the room's capacity (one drone per player, 2 x capacity live at most). Everything a drone allocates goes on the room's disposal path.
- Wire: one protocol bump. A `drones` list in the snapshot (id, owner, kind, position, yaw, tilt, state: flying, landed, falling, wrecked; about 16 bytes each), and a pilot bit in the player's stance byte so others draw the remote pose. Detonation and shoot-down are events on the existing explosion and shot lists.
- Rendering stays single-camera: while flying, the one camera moves to the drone and renders from there with the OSD on the HUD layer. No second view, no picture-in-picture, so draw calls and frame time stay within today's budgets. Streaming follows the camera, so a drone 300 m out loads cells there the same way a car would.
- Models: look for CC0 or CC BY drone models on Sketchfab first (a generic white quadcopter and a carbon FPV quad, plus a handheld remote), each recorded in `CREDITS.md`. If nothing clean and unbranded turns up, build simple ones in code. Rotors spin by node rotation and blur into a disc at speed, like the helicopters.
- Inventory: both drones are items in the testing armory now. With `ARMORY=street` the camera drone is bought at a shop and the bomb drone is found at the military base.
- Tests: Vitest for drone flight, range and battery, the link drop on damage, hit tracing and the blast; a Playwright spec where one client flies a drone and the other sees it and shoots it down. Check frame time while flying on Low.
- Verify in the real game with headless screenshots: the drone flying, the FPV view, a detonation and a drone being shot down.

**Order** (one PR each, labelled `full-ci` because they touch netcode): (1) the camera drone with the remote, the FPV view and the wire; (2) shooting drones down; (3) the bomb drone and its detonation.

**M5b. Jetpack and powered flight suit** (the owner's ask, 2026-12-03. The jetpack is built: `shared/jetpack.ts`, PRs 1 and 2 below in one PR; the suit is planned, not built)
The owner asked for an Iron Man suit. That is Marvel's character, so nothing here uses its name, colours, arc-reactor chest or faceplate silhouette; the suit is our own design (below). The bigger risk is balance: a flying, armored, missile-firing player beats every aircraft, tank and cop already built, and in a room of 10 ruins the game for the other nine. So both items are limited by fuel, heat and counters, and the suit is rare.

What the code gives us (checked against `main`):
- **Flight feel.** `shared/aircraft.ts` has the F-35B's hover and the helicopters' `handling` (disc, cyclic, a velocity the stick asks for). `shared/drones.ts` has tilt-limited acceleration so a small flyer spools up and drifts. A jetpack is that model on a body.
- **Falling and the parachute.** `shared/chute.ts` already opens a canopy from `MoveMode.Fall`, as a pure function of state and input so the client predicts it exactly. A jetpack that runs dry drops into `Fall`, and the chute still works. `fall.ts` already handles landing damage.
- **Lock-on.** `shared/homing.ts` (`lockCandidate`, `LockTarget`, `SeekerSpec.clear`) and the Stinger seeker in `Combat` (~1551) lock aircraft and tanks. Adding a flyer to the target list is a small change.
- **Items.** `shared/gear.ts` (`GEAR`, bit per index, no new wire message) is where a worn, kept item belongs. `ARMORY` loadouts decide what a player starts with.
- **Fuel.** `shared/fuel.ts` has fuel sites (the Harbor Key station) for vehicles. A jetpack refuels there.
- **Poses.** `HOLDS` in `client/src/weapons.ts` poses the arms for held items (the drone remote uses it). Rocketbox has no flying clips.

**Design**
1. **Jetpack** (a twin-tank backpack, generic, no brand).
   - Controls: with the pack on, Space (hold) thrusts up; WASD steers (camera-relative); C descends; Shift boosts (burns fuel 2x). Release everything and it hovers, fuel still burning at a lower rate. On touch, the JUMP button becomes a THRUST button while the pack is on (the way `chute-prompt.ts` swaps it for the canopy), with the stick steering.
   - Numbers (tuning start): lift 9 m/s up, 14 m/s forward, 22 m/s boosted, ceiling 80 m above the ground, tilt-limited acceleration like the drones. About 12 s of fuel from full (hover costs a third of boost). Fuel refills at fuel stations (a few seconds, cheap) and slowly on the ground (a minute from empty). Empty: the thrust cuts, the body drops into `Fall`, and Space opens the parachute as usual.
   - Hit while thrusting: a stagger (the body flinches and the thrust cuts for half a second), and a hit on the back tanks while above half fuel sets the pack alight (small explosion, the existing burning rules). It is an easy shot, which is the point.
   - You can shoot with a pistol or SMG one-handed while flying, aim as on foot. Heavy weapons (RPG, sniper, mortar, Stinger) cannot be raised while thrusting: land first.
2. **Powered flight suit.** Our own design: matte graphite and ice-white plates, teal emissive trim, rounded shoulder pods, an open-face helmet with a smoked visor, a rear thruster ring. No red and gold, no round chest light, no mask.
   - Flight is the jetpack's model with more of everything: 45 m/s top speed, a ceiling of 250 m, a hover with no fuel cost. **Heat** replaces fuel as the limit: boosting and firing fill a meter; at full the thrusters cut for 4 s and the wearer falls (parachute still works); it cools over about 12 s. About 40 s of continuous boost from cold.
   - Armor: a 250-point shield over the normal 100 HP. It absorbs bullets and blasts first, and regenerates only after 8 s without a hit. A broken shield also stutters the thrusters for 3 s. Bolt-action sniper hits count double against it; explosives count 1.5x. Falls and crashes still hurt (landing under thrust is soft).
   - Weapons (all through today's shot and rocket paths, no new damage code): a forearm pulse cannon (hitscan, costs heat per shot) and a four-missile micro-rocket volley with a 10 s cooldown, using `RocketKind` as the Stinger does. No unlimited anything: every shot adds heat.
   - **Counters.** The Stinger, and homing missiles from jets and helicopters, can lock a suit that is thrusting (a heat signature); a hover locks more slowly than a boost. A suit that is standing on the ground cannot be locked. Aircraft cannon, the Black Hawk door guns and the anti-air guns hit it as they would anything small. Police helicopters and wanted-level pursuit already work on any player, so a flying suit still draws a chase.
3. **How you get them.**
   - **Free Roam, jetpack:** an item in the `testing` armory from day one. With `ARMORY=street` it is bought for $25,000 (tuning start) at the military base's quartermaster window, a gear item the player keeps like scuba, with a use-up refill at the fuel stations. The price is the first dial if jetpacks are too common.
   - **Free Roam, suit:** not for sale. One suit per room, in a locked case in a guarded spot (proposal: the military base's lab hangar, with guards and the base's existing air defences nearby, so taking it is a fight). Whoever carries it is marked on the map for everyone. If the wearer dies, it drops where they fall and anyone can take it; if it is lost in water or never picked up, it respawns in the case after 20 minutes. The `testing` armory spawns it at the player's feet with a debug command for testing only.
   - **Zombie Survival:** neither item at first. Flying over zombies skips the mode's loop, and the progression plan (M6b, in flight in another thread) is the right place to decide. When it lands, the jetpack could be a high-price points purchase with short fuel; the suit stays out.
4. **Server and wire.**
   - Flight is kinematic: a per-tick step on the player controller with ground and wall sweeps by raycast, no Rapier body, so the cost is one extra branch per flyer. Pure function of state and input in `shared/jetpack.ts`, so the client predicts it exactly like the chute (`shared/chute.ts`). A new `MoveMode` value or the chute's trick of riding `side` and `move` (check the mode field's width in the snapshot before choosing).
   - Wire: a protocol bump. Fuel or heat and shield as a byte each in the owner's state; other players need only a thrust state (off, hover, boost) and the lean, in the stance byte or a small flag byte. Gear bits `jetpack` and `suit` go in the existing gear mask. Round-trip tests for each.
   - Online-ready rules: all state sits on the room's player; the suit case and its respawn timer belong to the room and dispose with it; per-room config (`jetpack: bool`, `suit: bool`, price) is an option passed to `Room`, read from env only in `main.ts`; one suit per room, never a global.
   - Anti-cheat: the server owns thrust, fuel, heat and shield, and clamps client position as it does for walking.
5. **Client.**
   - Animation is procedural in v1: the jetpack pose is upright with legs hanging and a lean from the velocity, the suit pose is the body pitched forward with limbs trailing, both bone offsets on the Rocketbox rig through `tools/rig` (no mocap, like the drone pilot's pose). Take-off and landing reuse the crouch and the soft-landing beat. If it looks stiff, a CC0 flight clip set is a later swap.
   - Models: jetpack and suit armor as separate rigid pieces parented to bones (chest, shoulders, arms, thighs, boots, helmet, back), not a second skinned mesh, so they take no skinning budget and unload with the character. Sketchfab CC0 or CC BY first, recorded in `CREDITS.md` and checked not to be fan art of a Marvel character; if nothing clean turns up, build them in code. Aim for under 15k triangles for the full suit and 3k for the pack.
   - FX and audio: exhaust flame as a short billboard plume plus heat shimmer (which needs `screenOnly()`), thruster loop as a positional sound with pitch and doppler, ignition and overheat alarm. **No new point lights** (the fixed light pool: a joining light re-keys every shader): the glow is emissive only, and `__game.lightKeyChanges` must stay 0.
   - HUD: fuel gauge (jetpack) or heat bar and shield ring (suit), altitude, and a missile-warning tone when a seeker is on you (reuse `lock-tone.ts`).
   - Streaming: a suit at 45 m/s crosses the mainland in about 15 s, faster than cells stream today. Streaming looks ahead along the velocity, and the speed cap is a tier setting if the Harbor Key crossing hitches again.

**Order** (one PR each; the first three are labelled `full-ci` because they change netcode and the wire):
1. **Jetpack core.** `shared/jetpack.ts`, fuel and refuel, fall into the chute, server step, snapshot and gear bits, a placeholder look (capsule plus flame), keys and touch button. Opus. Medium.
2. **Jetpack look and feel.** Model, pose, plume, thruster audio, HUD gauge, acquisition by armory and the quartermaster. Sonnet, with screenshots from the real game by day and night. Medium.
3. **Suit core.** Heat, shield, boost, the two weapons, lock-on of flyers, the case, carrier marker and respawn. Opus. Large.
4. **Suit look.** The armor set, flight pose, FX, audio and HUD. Sonnet or Opus. Medium to large; the pose is where I am least sure it will look right on the first try.
5. **Balance and perf pass.** Frame time while flying on Low, server tick with bots flying, streaming at speed, and tuning of every number above with the owner. Medium.

Jetpack, PRs 1 and 2: roughly a small milestone. Suit, 3 and 4: about twice that. Estimates are by relative size; I have not measured the flight feel or the model budget.

**Tests.** Vitest: flight and fuel, ceiling, the chute handover on empty, heat and shield rules, double damage on sniper hits, lock rules (a grounded suit cannot be locked), case drop and respawn, per-room isolation, disposal. Wire round-trips. Playwright with real clients: one flies and the other sees the thrust, the pack-fire and a Stinger kill. Verify in the real game with headless screenshots: hover, boost, the suit in the air, overheat, a Stinger hit, and the case in the hangar. Frame time on Low with two flyers.

**Open questions for the owner:** the jetpack's price and where it is sold; whether the one-suit contested case in the base is the right feel or you would rather the suit be a very expensive purchase; whether flying should add heat when police are on (proposal: no special rule); and the in-game name for each (code uses `jetpack` and `flightsuit`).

**M6. Modes and venues**
Team modes, Zombie Survival, the casino with blackjack, Club Lucero, and direct arrival links. Accounts and stats moved to the online track (O2). Modes run as rooms with a mode (O1).

**M6a. Casino resort overhaul** (player ask, 2026-11-30: "make it the size of the old game's, fancy and gaudy, a $50 billion budget"; top priority, ahead of zombie polish)
Today's casino is a 24 x 9 m, 40 m tower (216 m2) on a 30 x 18 m block, a 2.8 m-radius fountain forecourt, and a 24 x 30 m pocket room for the gaming floor south of the map. The old game's Palma de Sal resort (`public/palma-site.js`, `grand-resort-layout.js`, `resort-exterior.js` in the old repo) measured:

| | Old game | Ours now |
| --- | --- | --- |
| Footprint, x by z | about 85 x 76 m (x -91..-6, z 23..99), shorefront pads and a curved valet drive | 30 x 18 m block (x -76..-46, z 35..53) |
| Tower | 14.5 x 30 m, 21 levels to a penthouse pool at 96 m | 24 x 9 m, 40 m |
| Gaming arcade ("Salt Arcade") | 25 x 25 m plus a 13 x 19 m wing, two decks, triple-height cascade waterfall | 24 x 30 m single-level pocket room |
| Other halls | fan hall (atrium) 14.5 x 30 m, supper club 19 x 11 m, pool terrace, 2 curbside supercar bays | none |
| Forecourt | drive loop of about 60 m round a 6 m-radius centaur fountain | 2.2..3.7 m loop round a 1.7 m basin |

So the old resort is about 7x our footprint and 2.4x as tall. The gaming floor, lobby and gameplay (blackjack, roulette, slots) stay as they are; this is the building around them and its surroundings.

Scale rule: match the old footprint (about 85 x 76 m) and tower height (about 96 m), then exceed it on dressing. Our mainland ends at x -76 and z 76, so the resort needs land: a reclaimed quay on the south-west (x -92..-46, z 53..100) joined to the mainland, and the south-west block loses `casino`, `shops-s2` and its sidewalk slice. That moves neighbouring layout (`mainland.ts`, `city.ts`, lanes, sidewalks, the pedestrian graph, traffic routes, minimap POIs), so it goes in its own PR and is agreed with the mainland owner before it merges.

Visual targets ("gaudy"; gold, marble, neon, water, light):
1. **Facade and porte-cochere**: a monumental gold and marble tower with a tall glass crown, a sweeping canopy over the drive, columns and stepped terraces.
2. **Signage**: giant emissive LED and neon signs (PALMA DE SAL on the crown, CASINO on the arcade, a scrolling marquee), drawn with canvas textures as in `reference/claude-systems/casino-floor-view.js`. One emissive material per sign family so the draw cost stays flat.
3. **Water**: a large centaur fountain with jets, plus the cascade wall. Reuse the scanned centaur (#118).
4. **Atrium**: a triple-height lobby with crystal chandeliers and a grand stair.
5. **Gaming floor**: a dense floor (slot islands, pit tables, bars, a high-limit salon) built from instanced kit pieces.
6. **Night**: the tower is lit from 18:00 with up-lighting, a rooftop beacon and a bloom-free glow (emissive plus the existing light budget). It has to read from the whole bay.

Assets and budget: only the kit (`packages/client/src/kit/`, authored in code), CC0 or CC BY models (record each in `CREDITS.md`) and canvas textures. No hand-built one-off models and no Megascans. The Low tier is already over its 300-draw budget (see #139), so the resort must cost close to nothing there: merge per material, instance repeated pieces (columns, slots, lamps), swap to a single textured shell beyond about 80 m (the existing kit/shell LOD), no shadow casters on Low, and keep the interior (gaming floor, atrium) in its pocket room so it is only built when entered. Measure draw calls and triangles with `__game.scene` and `renderInfo()` on Low, Medium and High before each merge.

Order (one PR each, with screenshots by day and night):
1. This plan, with the measurements above.
2. Land and layout: the quay, the resort footprint and tower height in `mainland.ts` and `city.ts`; update lanes, sidewalks, pedestrians and the map in the same PR; tests in `world/*.test.ts`.
3. Tower and porte-cochere with the facade materials.
4. Forecourt: the drive loop, big fountain and lamps.
5. Signage and night lighting.
6. Atrium, chandeliers and the grand stair; the dense gaming floor.
7. Tuning pass on all three tiers.
Open questions for the owner: whether the south-west reclaimed quay is acceptable (it moves the mainland coast), and whether the interior stays a pocket room or becomes walk-in from the street (the old game was walk-in, which costs server collision and streaming).

**M6b. Zombie Survival progression** (built 2026-12-03 in one PR: points, the starting kit, finite ammo, wall buys, armor, the mystery crate, the SMG and LMG and late-joiner catch-up. Left from phase 7: price scaling by player count and points on the scoreboard. Scoped 2026-12-03; player ask: "start with a pistol and a bat in zombie mode and earn better guns")
Classes were considered and rejected: a free kit every life makes pickups and earned gear pointless. Zombie rooms instead follow the Call of Duty Zombies loop: start with a sidearm and a bat, earn points for kills, spend them between and during waves on better guns, ammo and armor, and lose everything when you go down. Free Roam is unchanged.

What the code does today (checked against `main`):
- A zombie room is a Free Roam room with `mode: 'zombies'`. `ZombieWaves` (`shared/zombies/rules.ts`) runs the phases; `Zombies` (`server/src/zombies.ts`) runs the bodies. A wave is `4 + 3 x wave` zombies (cap 80, 20 alive at once), 50 HP walkers and 30 HP runners from wave 3. A wave clear pays every player still up a flat `ZOMBIE_WAVE_BONUS x wave` in **cash** through `host.give`.
- Kills credit nobody: `Combat.hurt` knows the attacker and whether it was a headshot (line ~1087), but `Zombies.damage(id, amount, tick)` takes neither.
- Players who go down are out until the next game (`fallen`), and rise as zombies after `ZOMBIE_PLAYER_RISE_TICKS`. So "lose your loadout on death" is already how the mode works; only the starting kit needs to change.
- Everyone starts with `LOADOUTS[armory]`, set per server by the `ARMORY` env (`testing` gives the carbine, sidearm, sniper, shotgun, RPG, flamethrower, C4, mines, grenades, Molotovs and drones; `street` gives a bat). Zombie rooms inherit it, so today they start with a full test armory.
- There is no reserve ammo: a gun has a magazine and reloads are free. Players have 100 HP and no armor (armor exists only for vehicles). Weapons use 17 of the 32 ids the snapshot's 5-bit weapon field and 32-bit `owned` mask allow.
- Cash is account-keyed and saved (`Economy`, `Wallet`), so it must not be the points currency.

**Design**
1. **Points, not cash.** A per-match, per-player balance owned by the room's `Zombies` and disposed with it (online-ready rules 1, 2 and 5). It is never saved and never touches the Wallet. Account-keyed stats (best wave, total kills) can ride on the existing stats path later.
2. **Earning.** 10 per hit on a zombie, plus a bonus on the kill: 60 body, 100 headshot, 130 melee, 70 for fire or explosives (CoD's numbers, to be tuned). Killing an outbreak officer or a pedestrian pays nothing. The flat wave-clear cash bonus goes away in zombie rooms (it would let a player bank account cash from a mode where cash does nothing) and becomes a small points bonus. This needs `Zombies.damage` to take the attacker and the hit zone, threaded from `Combat.hurt`.
3. **Starting kit.** Sidearm (with spare magazines) and bat, plus fists, regardless of `ARMORY`. This is a new per-room `loadout` option passed to `Room` (online-ready rule 3), not an env read inside the sim. Late joiners get the same kit and a catch-up balance (half the room's median, rounded to 50) so joining wave 6 is not hopeless.
4. **Spending** (all server-authoritative: the client sends a buy request, the server checks distance, points and ownership, then deducts and grants, like `GearActionCode.Buy`).
   - **Wall buys.** 5 or 6 on shop fronts of Harbor Key near `ZOMBIE_ZONE`, each selling one gun for its price, ammo for it at half price, and nothing else. Interact (E; a contextual button on touch).
   - **Mystery crate.** One fixed crate, 950 points for a random gun weighted toward the better ones. It stays in one place in v1 (CoD's moving box is later).
   - **Armor.** A 50-point plate that absorbs zombie damage first. Applied inside the zombie host's `hurt` path, so the generic combat code is untouched. Rebuy between waves.
   - **Ammo.** Zombie rooms get reserve ammo (see risks); a refill is 500 for the gun in hand, and an ammo drop item can come later.
   - **Heavy tier, later.** The LMG robot dog (built separately) and a bought-per-life drone or turret. Out of this scope.
5. **Loss on death.** Points, guns and armor are all dropped with the player. Nothing carries to the next game.

**Starting price table** (first guess, to be tuned with a simulated run in the unit tests, not by feel): sidearm and bat free; shotgun 500; SMG 1000; carbine 1500; sniper 2500; flamethrower 3000; RPG only from the crate; armor 1000; ammo 500; crate 950. Cumulative kills through wave 5 are about 65, or 4,000 to 5,000 points solo, so the carbine is a wave-3 or 4 purchase and the sniper wave 6 or later. Co-op splits kills, so prices should scale mildly with the room's player count (+15 % per extra player, decided in the balance pass).

**New weapons.** Existing: sidearm, bat, shotgun, carbine, sniper, flamethrower, RPG, grenades. Missing for a proper ladder: a **SMG** (cheap, fast, low damage, so wave 2 to 5 has a gun between sidearm and carbine) and an **LMG** (large magazine, wave 8+). Optionally a revolver as the crate's long shot. Each needs a free model (CC0 first, then CC BY, recorded in `CREDITS.md`), a first-person and third-person pose, a `WEAPONS` entry (the bit and id room exists) and sound from the recordings we already hold. Sketchfab downloads need `SKETCHFAB_API_TOKEN` in the environment. Gun feel (recoil, sounds, aim down sights) follows `docs/GUN-AUDIO.md`.

**Wire and UI.**
- Points, armor, reserve ammo and the shop prompts are per-player, so they go in the existing per-player `ZombieStateMessage` (sent when `dirty`), not the 15 Hz snapshot (online-ready rule 6: no strings there either). Weapon names and prices come from shared constant tables. Adding fields is a protocol bump with a round-trip test, so that PR gets the `full-ci` label.
- HUD: points under the wave banner (`client/src/zombie-ui.ts`), an interact prompt with the price when near a wall buy or the crate, an armor bar next to health, reserve ammo beside the magazine count. Phone: one contextual BUY button that appears near a buy point; no other new controls. Check on iPhone Chrome, since the user plays there.

**Phases** (one PR each; sizes are rough Claude build effort):
1. *Points and kill credit* (small): thread attacker and zone into `Zombies.damage`, per-player points on the room, HUD line, drop the cash bonus, tests for the earn table. Screenshot of the HUD.
2. *Starting kit* (small): per-room `loadout` option, zombie rooms start with sidearm and bat, a test that `ARMORY` no longer changes zombie rooms.
3. *Reserve ammo* (medium, `full-ci`): spare magazines per weapon in zombie rooms only, finite reloads, HUD counter, ammo wall buy. Free Roam keeps free reloads.
4. *Wall buys and phone button* (medium, `full-ci`): server buy request, the six locations placed from layout lands (`mapPois` entries so they show on the map), interact prompt, the BUY button on touch, a Playwright spec with two clients buying.
5. *Armor and mystery crate* (medium): armor in the zombie hurt path, the crate with a weighted table and a roll animation, tests that a bought gun is lost on death.
6. *New guns* (large, mostly assets): SMG, then LMG, with models, sounds, poses and credits, then the price and crate-table balance pass using the simulated run.
7. *Polish and hand-off*: late-joiner catch-up, price scaling by player count, scoreboard shows points and kills, then the LMG robot dog and other heavy items as their own milestones.

**Risks and open questions.**
- Reserve ammo is a real combat change in a shared system; it is limited to zombie rooms behind the loadout option so Free Roam does not change.
- A fixed crate and few wall buys mean players camp the start plaza. The zone is small (4 m radius) and the map is large, so buys spread out, but that needs a playtest.
- Free Roam still starts everyone with the testing armory (`ARMORY=testing`). The earlier open item stands: switch to `ARMORY=street` (bat only, guns are pickups) before any public launch. This scope does not depend on it, and zombie rooms ignore the setting after phase 2.
- Questions for the owner: (a) should a teammate be able to revive a downed player (CoD does, and the mode is co-op), or is down final as it is today? (b) free sidearm ammo forever, or finite from the start? (c) should points be shared in a co-op room or individual (recommended: individual, with a small team bonus)?

**M6c. Unique building interiors** (the owner's ask, 2026-12-03: "make each store or building unique on the inside; assets can be reused, but every store shouldn't look the same; a convenience store and a bar with an open front facing the beach". Scoped, not built.)

**What's inside today** (checked against `main` by dumping `walkInPlan` for every building in `CITY`):

| Building | Footprint, storeys | Inside now |
| --- | --- | --- |
| `shops-c1`, `shops-s1`, `shops-s2`, `deco-w1`, `deco-e1`, `deco-e2`, `market-1`, `market-2`, `pelican-fuel` | 9 storefronts | The **same** shop floor in all nine: one counter, eight wall shelves, six double gondolas and a plant, in grey; a 3.2 m stock room at the back where the building is deep enough. Flats above where there are upper storeys |
| `cafe` (Mangle Café, mainland) | 14 x 12, 1 | **Empty**: the `cafe` room use plans no furniture |
| `garage` (Bayfront Motor Works), `lantern-service` | 14 x 7 and 8 x 10, 1 | The same seven pieces: two benches, two red cabinets, drums, tyres, a shelf |
| `house-1` to `house-4` | 12 x 10 or 12 x 12, 1 | A living room and a kitchen (houses 1 and 2 have no bedroom), or those plus two bedrooms |
| `biscayne-tower` (Biscayne Mutual Tower) | 18 x 11, 4 | **Flats**, street floor included, although it is the bank's office tower (its `kind` is `bank`, which `useFor` doesn't know) |
| 8 towers and apartment blocks | lobby plus 4 to 10 floors | One lobby recipe for all eight (desk, sofa groups, armchairs, plants). Upstairs: the same flat, office or hotel-room recipes, cycled by index, in random fabric and wood tints |
| Bespoke: Club Lucero, the bank, Caffè Lanterna, Palazzo Mare, Casa Luma, the casino | | Their own hand-planned interiors. **Out of scope**, already unique |

Every walk-in piece of furniture is a box (or a few boxes) in one untextured vertex-coloured `paint` material inside the cell's interior soup (`kit/interior.ts`), so interiors cost no texture memory and no extra draws, and draw only within `INTERIOR_RANGE` (Low 28 m). That's why they're cheap, and also why they all look the same: one recipe per room use, varied only by tint.

**Where the bar and the convenience store go** (the owner's call, 2026-12-03: "facing the beach" means across the street from it, and the store goes on the same block as the bar). Harbor Key's east block (x 8 to 22, z -208 to -168) faces the beach across the waterfront avenue (x 30); the sand starts at x 38. Its two market halls become:

- **`market-1` becomes the beach bar** (14 x 18, one tall storey, x 15, z -198). Its 18 m east front faces the avenue, with the Beach Club deck straight across it (z -194 to -214). The east storefront becomes **open bays with roll-up shutters**: a shutter box over each bay, steel columns between them, no glass, so the room is open to the street and the sand beyond. Along the open edge a **drink rail with stools faces out** to the beach. The main bar counter runs along the back (west) wall with a back bar of bottles and two TVs over it, plus high-tops, a pool table and string lights. Board floor, faded turquoise and white walls, surf and fishing junk on the walls. A sign on the avenue front and a blade sign on the corner.
- **`market-2` becomes the corner bodega** (14 x 16, x 15, z -177), on the corner of the avenue and the south street (z -160), opposite the skate park. The counter by the door has the register, a lottery and scratch-card stand and an ATM. Behind the counter are cigarette and liquor shelves with a bulletproof-glass cage over the counter end. Glass-door coolers (drinks, beer, ice cream) run along the back wall, with three short snack aisles. Hot food and coffee sit on a side counter, with a newspaper rack and an ice chest out front by the door. Flyers in the windows, a striped awning and a lit sign. Dense, cluttered, warm fluorescent light: the opposite of the clean gas-station shop at Pelican Fuel.
- The covered **market alley between them stays** (its four stalls and keepers are untouched). The "Harbor Key Market" name moves to the alley's entrance sign.

**How the beach bar fits the other bars.** The Beach Club is a pool-deck day party with a DJ and its bar faces the pool. Club Lucero is a strip club, and the casino has lounges. The beach bar is the cheap, quiet dive between them: radio instead of a DJ, a TV with the game on, stools looking at the water, and a short walk across the avenue from the club, so the two read as a pair. It joins the drinking system as a third `BARS` zone (`shared/drink.ts`), so drinks, drunkenness and the order panel need no new code.

**Every other walk-in gets its own use**, fitted to its size and street:

| Building | Becomes | Why there | Signature pieces |
| --- | --- | --- | --- |
| `market-1` | Beach bar | Faces the beach and the Beach Club | Roll-up open front, out-facing drink rail and stools, back bar, pool table |
| `market-2` | Corner bodega | Same block as the bar, street corner | Counter cage, register, lottery, coolers, aisles, ATM |
| `pelican-fuel` | Gas-station mini-mart | Already a fuel station | Same template as the bodega, clean corporate palette: motor oil, car air fresheners, slushie machine, fewer aisles |
| `deco-e2` | Surf and skate shop | Faces the volleyball court and the beach | Board racks on the back wall, wetsuit and clothes rails, a sunglasses spinner, a workbench with a board on it |
| `deco-e1` | Pharmacy | Harbor Key's high street | Bright aisles, a pharmacy counter at the back, a blood-pressure kiosk, a photo counter |
| `deco-w1` (Ocean Deco) | Gun store with a range | Deep building (18 m), across from the bank | Glass display counters, a gun wall behind them (back wall), three range lanes along the long axis with booths and targets |
| `shops-c1` | Barber (west half) and pawn shop (east half) | 20 m strip with two street doors; split by a party wall | Barber: two chairs, mirrors, a waiting bench, a pole by the door. Pawn: glass cases, guitars and TVs on the back wall, a counter cage |
| `shops-s1` | Fish market and bait shop | Mainland waterfront by the moored cruisers | Iced display tables, a scale, chest freezers, rods and tackle on the back wall |
| `shops-s2` | Laundromat (flats above) | Mainland waterfront strip | Washers along the back wall, stacked dryers, a folding table, plastic chairs, a change machine |
| `cafe` (Mangle Café) | Cuban diner with a ventanita | Today it's empty | Counter with stools, booths along the windows, a walk-up coffee window on the street, pastry case. Different from Caffè Lanterna (Italian espresso and gelato) |
| `garage` | Auto repair | Already a garage | A two-post lift, a car body on it (a traffic model at its lowest LOD, static), tool chests, tyre racks, an office corner |
| `lantern-service` | Boat service yard | The yacht club | A RIB on a cradle, outboards on a stand, coiled lines, a chandlery shelf |
| `biscayne-tower` | The bank's offices | It's the bank's tower | Security desk lobby, open-plan offices, a boardroom on the top floor (fixes the flats bug) |
| `house-1` to `house-4` | Four different households | | A beach family, a retired couple, a surfer share house, and a grow house (grow tents and lamps; a hook for a later crime job). Every house gets a bedroom |

**Towers and upper floors.** Same rooms, different tenants:
- **Lobbies by tenant:** Hotel Maravela as a hotel (reception with key wall, luggage carts, a lobby bar), 810 Brickell and the two office towers as corporate lobbies (security desk, turnstiles, a big plant wall), the four apartment blocks as residential lobbies (mailbox wall, concierge desk, bike rack, a package pile).
- **Upstairs, one style per flat or company**, chosen by seed: modern, retro, student or family flats, and law-firm (dark wood), start-up (open plan, beanbags) or call-centre (cubicles) offices. Neighbouring flats never repeat a style; each floor of an office tower is one company.

**System design**
- **Venues as data** (`shared/world/venues.ts`, pure and deterministic): a table from building id to a list of venues. Each venue has a template kind, the plan rect it fills (a whole street floor, or half of `shops-c1`), a display name for the sign, a palette id and a seed. No module state. Per-room config doesn't change it (it's the world, like the layout).
- **Templates** (`shared/walk-in/templates/*.ts`): `plan(room, doors, windows, rng, palette) -> Furniture[]`, one per venue kind. `walkInPlan` calls the venue's template for the rooms it covers instead of `groupsFor`. Templates use the planner's rules as helpers rather than repeating them: doors and the stair landing stay clear, **tall pieces only on back walls** so street windows stay vaultable, nothing taller than a sill within 0.9 m of street glass, and solid pieces stay out of the cars-only and shaft boxes. Unit tests for every template check those rules on every building it lands in.
- **New furniture kinds** (`FurnitureKind`): cooler, register, lottery stand, ATM, display case, gun wall, range booth, target, barber chair, mirror, washer, dryer, booth, stool, drink rail, back bar, pool table, wall TV, board rack, clothes rail, ice table, chest freezer, car lift, tool chest, boat cradle, grow tent, mailbox wall, turnstile, cubicle. Each one is drawn in `kit/interior.ts` from a few boxes, in the paint material, like today's. Solid ones are colliders the server already builds from the plan.
- **Per-building variation:** the palette sets wall paint, floor tint, trim and the accent colour of fixtures (vertex colour on the plaster and tile soups, so it's free). The seed sets layout choices (which wall the counter takes, aisle count, which tenant style). The name goes to `signs.ts`, so every venue has its own face or blade sign outside.
- **Stock that reads as stock:** shelves, coolers and back bars get product rows. On Medium and High these are small boxes merged into the soup. On Low they're one quad per shelf face with a stock texture. One small **retail atlas** (512², KTX2 or WebP, about 0.2 MB, made by us or CC0, no real brands) covers bottles, cans, chip bags, boxes, clothes and pharmacy packs. It loads on `Kit.wake` the first time a shop comes within `INTERIOR_RANGE`, so it never joins the first download.
- **Far windows match:** the painted rooms behind far storefronts (`shop-rooms.ts`) get a venue attribute per quad that picks a fixture profile (aisles, coolers, a back bar, washers, booths, a gun wall) and the palette, still one draw and no textures.
- **The open front** is a footprint option, `openFront: 'e'`. The kit plans that side's ground modules as open bays (a new `ground-rollup-open` piece: shutter box, side guides, no glass) and the walk-in planner treats the whole side as a doorway for clearance. `fracture()` cuts the columns and shutter boxes as chunks like any wall panel. Removing those panes changes the glass ids, which means a protocol bump.

**Assets** (rule 1: reuse first):
- **Reused:** `casino/bar-stool-leather` and `palazzo/counter-stool` (bar and diner stools), `street/cafe-chair` and `cafe-table`, `estate/stool-metal`, `estate/plant-potted`, `casa/side-table`, the traffic cars (the car on the lift, lowest LOD), the RIB (on the cradle), and the existing pedestrian cast for staff.
- **To find** (Poly Haven CC0 first, then Sketchfab CC BY, each in `CREDITS.md` with `pnpm assets:credits`): a pool table, a barber chair, a washing machine, a glass-door cooler and a cash register. These five are the pieces where boxes look worst. Anything that doesn't turn up clean is built from boxes like the rest.
- **Cap:** at most four instanced models per venue, loaded when the venue first comes within `INTERIOR_RANGE` and disposed with the cell.

**Performance** (budgets don't move):
- **Draws:** box furniture adds none (same soups). The retail atlas adds one material, so at most one draw per cell with a shop in range. Instanced hero models add one draw each, only inside `INTERIOR_RANGE`. The spawn view must not move: the Mangle Café is about 20 m from the spawn, which faces it, so on Low its diner draws at the perf check. **The café diner gets a hard cap of 2 extra Low draws and 15k triangles**, measured by the draw-calls workflow and `perf/slice.spec.ts` in its PR.
- **Triangles:** Low is about 700k of 800k at the perf spawn. Each venue is capped at 15k Low triangles inside range (product boxes are Medium-up only; on Low stock is the atlas quad). A test sums each venue's furniture triangles from the plan so a template can't creep past it.
- **Server:** every solid piece is a static collider in every room. Templates merge rows (an aisle is one collider, not six shelves) so solid pieces per building stay within 1.5x today's. Check `new Destruction` and room start time in the container before and after (today about 28 ms); no per-tick cost.
- **Memory:** nothing new stays loaded past the cell. The leak test's GPU-resource baseline covers the atlas and the instanced models.

**Destruction stays as it is.** The furniture is still `Furniture` in the plan, so `furnitureOwners` drops it with the slab or ceiling over it, rubble buries it, and the 10-minute rebuild puts it back exactly (the plan is a pure function of the building). A blown-off facade shows the venue behind it. The barber/pawn party wall is a light partition that holds nothing up. The beach bar's open bays are just walls with bigger holes: its roof is held by the columns and the three closed walls, and a test brings the front columns down and checks the roof falls. Every venue keeps its stairwell (where the building has one) and its stair sign.

**People and interactions per venue.** Staff are stationary keepers like the market's (a pose and a look from the street cast, killable; the server holds only alive or down and the respawn timer, owned by the room). The look comes first. Gameplay follows, one small PR per venue, after the owner signs off on it:
- **Bodega and mini-mart:** a clerk behind the counter. Buy snacks and first-aid wraps through the market's goods and counter panel (`shared/market`). Hold up the clerk (aim at them, like the bank's hold-up) for the register's cash and a heat bump. Scratch cards later ($2, server-seeded odds).
- **Beach bar:** a bartender, drinks through `BARS`, patrons seated on the out-facing stools (the seated pose from blackjack), the radio playing. The pool table is decorative at first.
- **Gun store (built, #729):** Ocean Deco Arms. The clerk behind the display cases serves anyone on foot at the counter (`shared/gun-store.ts` `gunStoreCounter`, built from the walk-in plan, so a blown facade never strands it). One price table, `GUN_STORE`: sidearm $600, shotgun $1,800, SMG $2,500, carbine $4,000, sniper $9,000, LMG $14,000, grenade $250, Molotov $150, body armor $1,500 (repair $500), ammo per magazine charged pro rata for what a refill adds, and an ammo box (every owned gun to full) at 10% off. Not sold: launchers, the flamethrower, charges and drones (the base keeps those). Rules:
  - The server decides every sale: on foot, at the counter, alive, the clerk in and not robbed, not shut out, the cash in hand (paid through the Wallet). Each request carries a seq served once, and one request a player a tick, so a double tap or a replay spends once. Messages `GunStoreAction` 72 and `GunStoreState` 73 (protocol 125).
  - Bought guns are kept on death (`Arms.bought`), coming back with one magazine and nothing spare. Picked-up guns are still lost. Body armor (50 points) soaks rounds before health and goes with the body; it cracks when it runs out.
  - Free Roam ammo is finite for the store's stock (`finiteAmmo`, the zombie reserve table shared): a bought or picked-up gun has spare rounds the HUD shows and the counter refills. The armory's starting kit keeps free reloads, so under the default `testing` armory the store only really sells the SMG, LMG and armor; under `ARMORY=street` everything. Drawing a gun inside shuts the counter to you for a minute.
  - Zombie rooms: no store (their points shop is unchanged).
  - Not yet: the range as a scored minigame, a killable clerk heist beyond the existing till hold-up, selling guns back, attachments. The default armory flip to `street` waits for a playtest of the bat-to-store loop (`ARMORY=street STARTING_CASH=20000 pnpm dev` locally).
- **Pawn shop:** sells random street items and buys heist loot.
- **Fish market:** a fishmonger. Spearfishing pays the moment you land a catch (`server/src/spearfish.ts`); carrying it here to sell instead is an option for the owner.
- **Auto repair and boat service:** pay to repair your car or boat.
- **Diner:** a waiter, patrons in booths, food restores health (the market's snack good). Coffee from the ventanita.
- **Barber:** the hook for the online track's character customization later; a barber and a customer in the chair now.
- **Laundromat, pharmacy, surf shop, offices, flats:** ambient people (a patron folding, a pharmacist, a clerk, desk workers seated). Pharmacy sells wraps.
- **Online-ready rules:** keepers, tills and timers belong to the `Room` and dispose with it. Prices are constants or room options. Cash goes through `Wallet`. Names go in event messages, not the snapshot.

**Phases** (one PR each, screenshots in the real game on Low and Medium for every visual PR; effort is rough thread-days):
1. **Venue system** (Opus, about 1): `venues.ts`, the template hook in `walkInPlan`, palettes and signs, the rules tests. Fixes along the way: Biscayne Tower's flats, the empty Mangle Café shell (a first diner pass), bedrooms in houses 1 and 2.
2. **The beach bar** (Opus, about 1.5 to 2, `full-ci`: protocol bump for the glass and chunk ids): `openFront`, the roll-up kit piece, the template, the `BARS` zone, sign, map POI rename.
3. **The bodega and the mini-mart** (Sonnet, about 1 to 1.5): the convenience template with its two palettes, the retail atlas, coolers and the counter cage.
4. **Mainland street venues** (Sonnet, about 1.5): the Cuban diner (within its perf cap), laundromat, barber and pawn split, fish market, auto repair.
5. **Harbor Key and Lantern venues** (Sonnet, about 1.5 to 2, maybe two PRs): gun store and range, pharmacy, surf shop, boat service, the four households.
6. **Towers** (Sonnet, about 1): lobbies by tenant, flat and office styles, the bank's offices.
7. **Far windows** (Sonnet, about 0.5): venue profiles in `shop-rooms.ts`.
8. **Staff and interactions** (Sonnet or Opus, about 0.5 to 1 each, after sign-off): keepers first, then bodega buy and hold-up, bar patrons, gun store with `ARMORY=street`, repairs.

The look (1 to 7) is about 8 to 10 thread-days. Interactions are extra and come one at a time.

**Risks.** Boxes only go so far: up close a box barber chair or pool table reads as placeholder, so those five sourced models matter most. If they don't turn up clean, those venues will look good from the door and plain up close. The Low triangle headroom is shared with every other feature, so the per-venue caps are hard limits. The café sits in the perf view and is the one to watch.

**Open questions for the owner:** the venue list (swap anything: liquor store, nail salon, tattoo parlour and gym are the obvious alternatives); whether shop hold-ups should exist in Free Roam (heat applies only when police are on); and whether the bar should get a name now or wait for the game's rename.

**M7. Polish**
A credits screen (required by CC BY), phone controls, quality tuning, and a 30-minute soak test with 16 bot players.

**M7a. Carjack animation realism** (after the 5-star SWAT work)
The first carjack (#77) is a single 1.5 s mocap door pull. The pass makes it read like GTA, in beats the server drives and the client plays:
1. Approach and grab: the player walks to the door and the hand lands on the handle (IK on the arm to the door-handle point, solved on the client from the car's door anchor; real mocap for the body).
2. Door opens: the door swings on its hinge (a car-model node or a client-side rotation) and the driver reacts.
3. Struggle: the driver resists for a short, seeded time (grab-and-hold mocap on both bodies, with the thief's pull synced so the two stay joined at the hands and shoulder).
4. Drag out and fall: the driver is pulled out and goes to the existing client ragdoll with the pull's velocity (knockdown is already server state).
5. Slide in and shut: the thief climbs in, the door closes, and the car is theirs.
Variants: driver's side and passenger side (mirrored or separate clips, chosen from the thief's approach), and a driver who flees or begs (hands-up and run-away mocap) instead of fighting. Today's `FIGHT_CHANCE` splits fight from flee; this adds the begging branch.
Constraints: real mocap only (Rocketbox, or free CC0 clip sets retargeted through `tools/rig`, with each source in `CREDITS.md`); no new per-tick server cost beyond the existing `jack` state; per-beat timings are shared constants so prediction and the server agree; clips load with the character set and dispose with it; verify on a phone-tier budget.
Open question: Rocketbox has no seated-to-exit or grab-and-drag clips, so beats 3 and 4 need either a free CC0 pack (Quaternius/Mixamo-style clips are not allowed if licence-restricted) or a pose-driven fallback with IK and ragdoll. Scope the sources first.

The rural Outpost map is out of scope unless you ask for it.

### Online track (O1 to O5)

This makes it a real online game. It runs alongside M5 to M7 and touches mostly the server's process wiring, the client's boot and new packages, so it can proceed in parallel with content work. Details, measurements, costs and the owner's decisions are in `docs/ONLINE.md`.

**O1. Rooms, home screen and reconnect** (start now)
A room manager (many rooms per process, one scheduler, `ROOM_CAPACITY` default 10, `MAX_ROOMS`), `Room.dispose()` with a leak test, a home screen with quick join (fullest room under its soft cap) and a room browser, a client world that starts and tears down without a reload, a 30 s reconnect grace, a graceful drain on deploy with automatic rejoin, a version-mismatch reload prompt, and a multi-room perf job (3 rooms of 10 bots at 0.5 CPU) that sets `MAX_ROOMS`.

**O2. Accounts and persistence** (built behind config; live once the owner sets up Render Postgres and a Google OAuth client, see `docs/ONLINE.md`)
Postgres (Render) behind a `Store` interface (in memory for dev and tests), Sign in with Google checked by the server, unique filtered usernames, account roles (player, tester, admin, owner), guest play, signed join tickets, write-behind saves of cash, stats and unlocks, one session per account, privacy policy, terms and account deletion.

**O3. Friends and presence**
Friends, requests, blocks, presence from game-server heartbeats, join a friend's room when there's space, invites, join privacy settings, name tags, the Tab scoreboard and an AFK kick.

**O4. Moderation and more servers** (before any public launch)
Reports, mutes, admin kick, ban and rename, rate limits, then extra game services and regions registered with the directory when one instance fills.

**O5. Player feature requests** (spec: `docs/FEATURE-REQUESTS.md`, 2026-12-03)
A signed-in player submits a request; a no-tools Claude call drafts a spec, a tier and a price; the owner approves or rejects on `/admin.html`; the player pays with Stripe Checkout (or uses a free request from their role's monthly quota); Claude Code builds the owner-approved spec in GitHub Actions on its own branch with no production secrets and a compute cap per tier; the owner reviews and merges the PR; failures and rejected results refund in full. Every outside service is optional on its own and the whole system is off in production until `FEATURE_REQUESTS=1`.
- FR1 core (state machine, store, quotas, API, triage), FR2 payments (fake + Stripe), FR3 builds (fake, manual, GitHub workflow), FR4 player panel, admin page and e2e, FR5 owner setup and launch (testers first, then Stripe test mode, then live).

**O5b. Upvotes, crowdfunding and automatic builds** (spec: `docs/FEATURE-REQUESTS.md` Part 2, 2026-12-04; not built)
A public board of requests (triage-written titles and summaries, never the raw text) that eligible players upvote: signed in, 2+ hours played, account 7+ days old, 10 open votes each. A request that passes a vote threshold scaled to active players, has funding (an owner-set community budget, a single sponsor, or later pooled pledges) and passes automatic gates (triage ok, a second no-tools spec check, small or medium tier, budget, kill switch) is built automatically after a 24-hour owner veto window. Recommended: the build opens a PR with a playable preview, and the merge to the live game stays the owner's click. Pooled pledges wait for Stripe's approval (crowdfunding is on its restricted list), save the card and charge only when the feature ships.
- FR6 board and votes (votes only rank the owner's queue), FR7 automatic queue (threshold, spec check, veto window, community budget), FR8 inbox and owner alerts, FR9 preview deploys, FR10 pledges (after Stripe approval), FR11 anti-abuse hardening, FR12 owner launch prep.

Character customization is its own track (C1 to C5, below). It needs O2 only to save a look to an account; guests keep theirs in the browser.

### Character customization track (C1 to C5)

The owner's ask (2026-12-03): pick a face, skin, hair, body, clothes and accessories, saved to the account and seen by everyone in the room. Approved to build overnight, phase by phase.

**What the pipeline allows, honestly.** Every character is a Microsoft Rocketbox avatar (MIT) on the shared 80-bone Bip01 rig. Each is three skinned meshes: `body` (the outfit, baked into one 1024 texture with the arms and legs), `head` (face and scalp, its own 1024 texture) and, on most, `opacity` (hair cards and lashes, a small alpha texture). Clothes are not separate meshes, so there is no shirt-and-trousers wardrobe without a new character base. A modular base (MakeHuman CC0, or a commercial kit) would mean redoing the rig, every clip set and the 26 pedestrians, and it would look worse than the Rocketbox scans next to them. So the plan works with what Rocketbox is:

- **Body and outfit = which avatar.** The player picks a whole Rocketbox avatar (the outfit and build come with it) from a curated roster of player bodies, about half women and half men, across skin tones and builds. Police, security and named-NPC bodies are left out so a player is never mistaken for a cop or Marisol. More avatars come in through `tools/rig/rocketbox.py` (the library has about 115 adults); each one is ~0.8 MB and 7k to 10k triangles.
- **Outfit colours = texture recolour.** The asset pipeline bakes a small mask per body texture (skin vs. cloth, from the head texture's skin colour) into the texture's alpha. A material node hue-shifts and darkens only the cloth, so a player picks a colour for the outfit without a second texture. Ship only if the screenshots look like dyed cloth, not a filter.
- **Hair colour = tint.** The opacity mesh's hair cards and the scalp region of the head texture take a multiply tint from a short natural palette (black, browns, auburn, blonde, grey) plus a few loud ones.
- **Face and skin = head swap (experimental).** All heads share the rig's head and neck bones, so another avatar's head mesh can be bound to the chosen body's skeleton by bone name. Neck seams and collar lines differ between avatars, so this is gated: it ships only for head/body pairs that pass a close-up screenshot check, listed in a compatibility table. If it doesn't hold up, face and skin tone come with the chosen body, and the roster is widened instead.
- **Accessories = rigid props on bones.** Hats, sunglasses, chains, watches, backpacks: small rigid meshes parented to the head, neck, wrist or spine bone (like the scuba tank), not skinned, so they cost no skinning and no vertex buffers. CC0 first, then CC BY from Sketchfab, each in `CREDITS.md`; a few simple ones (aviators, a cap) can be modelled in code if nothing clean turns up. Hats hide the hair cards (no clipping).
- **Not reachable in a browser this year:** sliders for face shape or body weight (Rocketbox has no blend shapes, and adding morphs would need sculpted targets per avatar). Say so in the editor's help text rather than fake it.

**Data model (`shared/look.ts`).** A `Look` is eight bytes, every field an index into a table in `shared`, so the server validates it with lookups and no strings:

| Byte | Field | Meaning |
|---|---|---|
| 0 | `body` | Index into `PLAYER_BODIES` (model id and which clip set: `female` or `male`). |
| 1 | `head` | 0 = the body's own head; else 1 + index into `PLAYER_HEADS` (C5, must be compatible with the body). |
| 2 | `outfit` | Main outfit colour: 0 = as scanned; else 1 + index into `OUTFIT_COLOURS` (C3). |
| 3 | `hair` | 0 = as scanned; else 1 + index into `HAIR_COLOURS` (C3). |
| 4 | `hat` | 0 = none; else 1 + index into `HATS` (C4). |
| 5 | `eyes` | 0 = none; else 1 + index into `EYEWEAR` (C4). |
| 6 | `extras` | Bit mask over `EXTRAS` (chain, watch, backpack) (C4). |
| 7 | `outfit2` | Second outfit colour: 0 = as scanned; else 1 + index into `OUTFIT_COLOURS` (C3). |

`normalizeLook()` clamps anything out of range or incompatible back to defaults, so an old client or a bad save never breaks a body. The default look is the current player body (civilian-1), so nobody changes until they choose to.

**Network.** The look never goes in the 15 Hz snapshot (online rule 6); it changes rarely and rides event messages:

- `SetLook` (client → server, 8 bytes): sent after Hello and whenever the player saves in the editor. Rate-limited (one a second); normalized on the server.
- `Looks` (server → clients): a list of `(player id u16, look 8 bytes)`. The whole room's looks go to a newcomer after Hello; a one-entry update goes to everyone when someone changes. A player who leaves needs no message (their avatar goes).
- Protocol version bump, round-trip tests in `shared/net`, and a Vitest for the server's validation and rate limit. Netcode PRs take the `full-ci` label.

**Saving.**

- Guests: `localStorage` (`look` key), read by the editor and sent in `SetLook`.
- Accounts: `Progress.look` (eight bytes as a hex string, null until chosen), saved write-behind like cash, never inside the tick. `GET /api/me` returns it and `PUT /api/me/look` saves it from the home screen. On sign-in a saved account look replaces the browser's; with none saved, the browser's look is adopted. Postgres gets a nullable column; the store contract test covers it.

**Editor (home screen).** A **Character** button under Play opens a full-screen editor: a turntable preview of the character (drag to turn, idle clip playing, soft studio light) and tabs for Body, Hair, Outfit, Accessories (each tab appears once its phase lands). Picking an option updates the preview at once; Save stores the look and closes, Cancel restores it. On a phone the preview takes the top half and the options scroll underneath as large tiles. The editor module and its renderer are a dynamic import, created when the editor opens and disposed when it closes (`releaseClone` for every preview clone), so the home screen's first load doesn't grow and nothing leaks into the world session. Body thumbnails are small pre-rendered WebP tiles built by the asset pipeline, so the grid doesn't load 20 characters.

**In game.** `avatarFor()` builds each player from their look instead of the fixed `characters/civilian-1`: the body model (LOD per tier as now), the clip set for its sex, the colour uniforms, the head and the accessories. A look change rebuilds that one avatar (old clone released). Until a body downloads, the player draws as the default body, never a capsule.

- **Male clip sets.** Players today only load the female sets. The male base set, strafe, party and hoops already exist; male dive, jump, stance, ledge, seat and kick do not. The bones share Biped axes, so the female sets play on male bodies as a fallback (checked in screenshots for floating feet and pelvis height), and proper male versions are baked through `tools/rig` as a follow-up.
- **Budgets (never raised).** Players already draw one character each, so triangles don't change. What grows is downloads and texture memory: up to one body per player. Bodies are lazy-loaded when a player with that look is in the room. On Low at most 6 distinct player bodies are resident; a player over the cap draws as the nearest loaded body of the same sex until a slot frees. Accessories share one small atlas. `perf/slice.spec.ts` (first download) and the memory check must stay green, and an e2e spec joins two clients with different looks.
- The 8-vertex-buffer rule holds: the pipeline already strips the extra Rocketbox UV and colour sets, and recolouring adds uniforms, not attributes. The buffer-count test covers player bodies.

**Phases.** Each is its own PR, checked in the real game with screenshots (the editor, the player in game, and the same player seen by a second client).

- **C1. Look and bodies:** `shared/look.ts`, `SetLook` and `Looks`, server validation and broadcast, `Progress.look`, the player-body roster, male clip fallback, `avatarFor()` by look, and a `?look=` URL flag for tests.
- **C2. Editor:** the home-screen editor with the turntable preview and the Body tab, local and account saving, phone layout.
- **C3. Colours:** baked cloth masks, outfit and hair colours, the Outfit and Hair tabs.
  - **Status (`character-colours`):** built as a shader dye rather than baked masks. `tools/assets/src/body-tones.ts` reads each body's skin tone, hair tone, head bounds and four main outfit colours (k-means, YCbCr) into `client/src/body-tones.json`; `client/src/outfit-dye.ts` recolours texels near the first two outfit colours (keeping their shading) and leaves skin alone, and recolours the hair cards plus the scalp above the eyes. Dyed materials are cached per body and colour and freed with the world and the editor. The editor's Colours page has Main colour, Second colour and Hair rows. Protocol 104 (byte 7 is now `outfit2`). The dye fades out under the ankle joint so shoes keep their colour (`character-fit-fixes`); a high-top sneaker's collar can still catch it. No sliders, only palettes.
- **C4. Accessories:** hats, eyewear and extras on bones, the Accessories tab, credits.
  - **Status (`character-accessories`):** nine hats (cap in four colours, two beanies, a bucket hat, two fedoras), four eyewear (sunglasses, aviators, round and tortoiseshell glasses) and two extras (gold chain, watch), authored in code at real sizes in `client/src/accessories.ts`, so no new assets or credits. `body-tones.ts` also measures where they go on each body in its bind pose: the hat band round skull and hugging hair (the depth from the forehead to the head joint, since buns are modelled into some head meshes), the crown, how far a bun reaches back (a hat's back stretches over it), the eyes from the rig's eye joints, a chain drape from the neck's girth and the chest, and the left wrist's cross-section. Each piece is placed in the bind pose and parented to its bone (head, chest, forearm), so it costs nothing per frame. The editor's Accessories page moves the camera in on the head. Protocol 105. Fixed in `character-fit-fixes`: a hat is sized to the skull plus at most 1.2 cm of hair, and the hair cards over its edge are hidden in the shader (dreadlocks hang from under it; an afro modelled into the head mesh lifts it at most 2 cm, `MAX_CROWN`); a bun pokes out of the back instead of stretching the hat; on a long sleeve (which reaches the hand on these models) the watch sits just out of the cuff on a wrist of ordinary size.
- **C5. More bodies and faces:** more Rocketbox avatars through `tools/rig`, the head-swap compatibility table, baked male clip sets.
  - **Status (`character-bodies`):** six more bodies (23 in all): business-female-03, female-adult-08, female-adult-12, business-male-05, male-adult-04 and male-adult-10 as `civilian-27` to `civilian-32`, built headless with `pip install bpy` (Blender 5.3) and `tools/rig/rocketbox.py avatar`. Blender's glTF importer has no meshopt decoder, so the materials GLB is decoded first (dequantized, textures to JPEG with the hair's opacity kept as PNG), and the built model is slimmed to the roster's texture sizes (1024 colour maps, 512 hair, no normal maps), about 0.6 to 0.9 MB each. The library has few dark-skinned women, so the women's side is still lighter-skinned than the men's. Still to do: the head-swap table and baked male clip sets.

Later, with the shop and economy: earned or bought items (an accessory unlocked by a heist) go through `Progress.unlocks`, and the editor greys out what the player doesn't own.

### Damage, gore and feel track (D1 to D5)

The owner's asks from 2026-11-30. Each step is its own small PR. They touch combat and rendering, not the online plumbing, so they can run beside M5 and the online track. Sequenced by how much they hurt play today and how much later steps reuse.

**Rules for every step.** World state stays per room (glass panes and car damage live on the room's objects; nothing module-level). Only what changes gameplay is server state: a broken pane (bullets and bodies pass it), a car's damage zones. Shards, blood, decals and dents are client-only and seeded from the event, like building debris. Nothing allocates in the tick: damage events reuse the existing snapshot event lists. Every client pool (decals, shards, pools) has a per-tier cap, recycles oldest first, and is freed by the world session's `dispose()`.

**D1. Aim and audio fixes** (now)
- The character faced the direction of travel while shots left along the camera, so strafing fired out of the shoulder. Fixed in the shared sim: the body faces the aim while firing or aiming (#129).
- **Strafe and backpedal locomotion.** With the body facing the aim, strafing plays the forward run sideways. Add 8-way walk and run clips (Rocketbox if it has them, else Quaternius UAL, CC0), blended by velocity relative to facing, with an upper-body aim offset for pitch. Client only.
- **Audio on iPhone.** Audio is live and works on desktop (26 sounds load, footsteps play). The likely iPhone gap is the ring/silent switch muting Web Audio; #131 keeps a silent media element playing where `navigator.audioSession` is unavailable. Verify on the owner's iPhone. Then fill what's missing: glass breaking (`plate-glass.ogg` is already in `assets/audio`), body hits and blood, car crumple and scrape, door and window sounds. Safari and Chrome-on-iOS audio checks move here from M7.

- **The M key muted the game (fixed).** M opened the map and also toggled mute, and the mute was saved, so opening the map an odd number of times left a player muted after every reload. Mute moved to N and an on-screen sound button (which also says "click for sound" until the browser lets audio start); the saved setting was reset for everyone. `?audio` shows the context state under the button.
- **Gun audio pass** (owner's ask, next after car crumple). Gunshots already play: a close and a far take per weapon (carbine, sidearm, rifle), crossfaded by distance, positional with air absorption, speed-of-sound delay and an outdoor reverb tail on Medium and High, plus bullet flybys and metal impacts. Missing: reload (mag out, mag in, charging handle per weapon), dry fire on an empty magazine, weapon switch and pickup sounds, shell casings landing, bullet impacts by surface (concrete, glass, water, bodies; most takes are already in `assets/audio/sfx/impacts`), and an indoor or street-canyon echo instead of the one open-air tail. Sources CC0 then CC BY, each shipped as Ogg plus an AAC or MP3 copy for Safari and iOS Chrome. Client only, except that reload start and empty-trigger events have to reach other players (one event on the existing swing or shot list, no new message type).

**D2. Gore** (the owner considers it important)
- Bullet hits on people: a seeded blood spray at the hit point (direction from the shot), heavier on headshots, using the snapshot's existing shot target and head flag. No new server state.
- Decals: blood splats on the ground and the wall behind the target (one raycast on the client), blood pools that grow under a body down or dead, drag trails while a downed body slides. Projected decals on walls, flat quads on the ground.
- Killing headshots burst the head (per HANDOFF), and explosion kills leave remains. Wounded bodies (ragdolls, peds) get a blood overlay on the skin material.
- Per tier: Low 24 decals and 2 pools, no wall decals, half the spray particles; Medium 96 decals and 8 pools; High 256 decals and 24 pools, with wet normal maps. Decals fade over 60 s (Low 20 s).
- Server cost: none beyond today. A `gore` setting (on by default, reduced, off) in the settings object, since some players will want it off.

**D3. Breakable glass**
- Every pane is breakable: kit windows and storefronts, tower glass, and car windows and windscreens. Melee, bullets, thrown or falling objects, blasts, cars and bodies break it.
- Server: kit panes already come from layout data, so pane ids are a pure function of the building id and its plan. The room keeps a bitset of broken panes (about 1 bit per pane, a few KB per room), sends breaks as events and the bitset on join. Bullet traces and melee check intact panes; a broken pane stops blocking shots and movement. Falling objects: debris chunks from building collapses break the panes they land on, resolved from the coarse collapse shapes on the server, not per-shard physics.
- Car glass: a few window zones per car (windscreen, sides, rear) as bits on the vehicle, in its snapshot. Bullets through a broken side window can hit the driver.
- Client: break a pane into a seeded set of instanced shards with a short fall and fade, a frame left in place, and the glass sound. Per tier: shards per pane Low 6, Medium 20, High 40, and 64, 256 or 512 live shards. Shards don't collide with players.
- Budget: a pane break is an event, not a body. The trace check is a lookup on the hit facade, so target under 0.02 ms per tick at 10 players.

**D4. Car deformation and damage**
- Both cars already lose health in a car-vs-car crash (the crash and bump hooks), but by closing speed alone, the same for each, and nothing shows except smoke. Scale each car's damage by the impulse it takes (a light car hit by a van takes more), from the impulse the contact solver already computes at the touching corner, and record where it hit.
- Damage zones per car (front, rear, left, right, roof), each 0 to 255, in the vehicle snapshot (5 bytes, only while damaged). Health stays the sum that sets smoke, fire and the wreck. Heavy front damage lowers top speed and pulls the steering; a crushed corner drops that wheel's grip.
- Client: crumple by moving vertices of the body mesh toward the car's centre within a zone, weighted by distance from the impact point (a precomputed per-vertex zone weight, applied in the vertex shader so it costs no CPU per frame). Panels hang or fall off past a threshold (bumper, bonnet, doors as separate parts once the models split them), headlights and windows break (D3), and wheels bend.
- Per tier: Low uses three zones and no loose panels; Medium and High do all five zones and panels.
- Budget: the impulse is already computed. Target no measurable tick cost.
- **Status (first pass, `car-crumple`):** five dent zones in `shared/dents.ts`, sent as 5 bytes behind a vehicle flag only once a car is dented (protocol 42). Each impact dents the end and side it came from, split by angle, so a T-bone dents the rammer's nose and the struck car's door, and a blast dents the side facing it and the roof. A fully caved front costs 30% of top speed; a car caved in more on one side pulls toward it while rolling (not at rest, so parked wrecks still settle). The client caves the body in per zone in the vertex stage from two per-car instance attributes, with a damage-scaled ripple for creases. All tiers use all five zones: the extra vertex cost is a few multiply-adds per body vertex, so a three-zone Low variant would mean a second shader for little gain (not measured yet; the perf job will show it). **Not yet:** damage scaled by mass (every car is still `CHEETAH.mass`, so the impulse is the closing speed), recomputed normals (creases show in the silhouette and reflections, not the shading), loose panels, broken headlights, bent wheels and per-wheel grip loss.

**Later: first-person mode** (distant future, the owner's ask; not scheduled)
A first-person camera from the head bone, with a separate arms-and-weapon view model, toggled per player. To keep it cheap to add, every change until then keeps aim and camera apart from the third-person rig: shots and swings come from the input's yaw and pitch (`aimRay`), never from the avatar's bones or the camera's position, and the body facing the aim lives in the shared sim (#129), not in the camera. The third-person camera stays one module that a first-person one can replace. Open questions for then: hiding the head mesh on our own avatar, and how vehicles and the scope look from inside.

**D5. More impacts**
Hydrants, posts, signs, small trees and street furniture knock over (the HANDOFF list), reusing the glass event path. Blood and damage in the water reuse the sea-life blood cloud.

### Weapon and gadget selector (buy-menu grid, #718: built; replaced the holsters)

The owner's ask from 2026-12-03: rethink how a player picks a weapon or gadget, without copying the radial wheel other open-world games use. Four options were mocked up; the owner picked **C, holsters** (2026-12-03), and it was built (see the holsters' Status below). On 2026-12-05 the owner asked for a tactical-shooter buy-menu layout instead (#718), which is close to option B and is now built: see **Status (`weapon-selector`, #718)** at the end of this section.

**Today.** 20 carried things share one row of small labels above the ammo (`hud.ts` `showSlots`) and a key each: 1 to 0, minus, equals and the right bracket for the first thirteen, F for the next throwable, J, K and L for the drones, Q for the next weapon. Jetpack (V), jet wing (X), wingsuit (Shift in the air) and parachute (Space) are separate. On phones the row is hidden behind the MORE panel. The mouse wheel is already camera zoom, and the game can't pause (rooms are live), so any picker has to be quick and must not freeze time.

Every option groups the arsenal the same way: **Hands** (fists, bat, sword), **Sidearms** (sidearm, SMG), **Long guns** (carbine, shotgun, sniper, LMG), **Heavy** (RPG, Stinger, flamethrower, mortar), **Throw & plant** (grenade, Molotov, C4, mine), **Remote** (camera drone, bomb drone, robot dog) and **Gear** (jetpack, jet wing, wingsuit, parachute, in green). Mockups are drawn over real in-game frames, in the Storm lobby's look (dark panels, orange accent, Saira and mono labels), at 1920×1080 and on an iPhone in landscape. They're in the project files under `weapon-selector/`. Icons in the mockups are from game-icons.net (CC BY 3.0); a real build would credit them or draw our own.

**A. Corner fan** (`a-corner-fan-desktop.png`, `a-corner-fan-phone.png`)
A quarter-circle fan that unfolds from the bottom-right corner, not a pie in the middle of the screen. The inner ring holds the seven groups; the outer arc shows the weapons in the hovered group as cards, with the hovered one named large.
- Desktop: hold Tab, sweep the mouse round the fan to pick a group, push out to pick a weapon, release to equip. 1 to 7 jump to a group; Q stays last weapon.
- Phone: press the weapon chip by the FIRE button and slide; lift the thumb to equip. The fan follows the thumb's natural arc.
- Pros: one gesture, fast once learned, keeps the middle of the screen (the target) clear, fits the right thumb well.
- Cons: still a radial gesture, so it's the closest to the thing we're avoiding; seven groups make a cramped inner ring; it covers the phone's right-hand buttons while open.

**B. Loadout board** (`b-loadout-board-desktop.png`, `b-loadout-board-phone.png`)
A full grid: one column per group, one tile per weapon with its ammo, the one in hand tagged.
- Desktop: hold Tab, move the highlight with the mouse or WASD, release to equip. Without Tab, 1 to 7 jump to a column and pressing the same number again steps down it.
- Phone: tap the weapon chip, the board opens as a sheet, tap a tile.
- Pros: shows everything at once with ammo, easiest to learn, grows to any number of weapons, simplest to build and test.
- Cons: covers most of the screen while the world keeps running, so it's slow mid-fight; finding a tile by eye takes longer than a reflex.

**C. Holsters** (`c-holsters-desktop.png`, `c-holsters-phone.png`)
Each group lives where it's worn on the character: long guns on the back, heavy on the shoulder, sidearms on the hip, throwables on the chest rig, remotes on the wrist, melee in the hands, gear in the pack. Callout lines join each holster on the body to a card.
- Desktop: hold Tab, the camera eases to the shoulder, flick toward a holster, flick again for the next thing in it, release to draw.
- Phone: hold the weapon chip and drag toward a holster card.
- Pros: the most original and the most in-world; it teaches where things are worn, and the draw animation could come from the right place.
- Cons: the directions are arbitrary to learn; it fails in cars, aircraft and boats where the body is hidden; it needs a camera move and per-holster draw animations, so it's the most work.

**D. Pockets and stash** (`d-pockets-desktop.png`, `d-pockets-phone.png`)
Four pockets are always on screen (bottom centre, replacing the ammo readout), and they hold whatever you choose. Everything else is in the stash, which opens above them.
- Desktop: 1 to 4 draw a pocket, Q swaps to the last one. Hold Tab for the stash; hover anything and press 1 to 4 to drop it into that pocket.
- Phone: tap a pocket to draw it (PUBG-style slots players already know). Long-press a pocket to open the stash and drag a weapon onto a pocket.
- New pickups fill an empty pocket by themselves, so a player who never opens the stash still gets their guns.
- Pros: the fastest in a fight (one key or one tap, no overlay); four slots on phone fit the bottom edge without touching the right-hand buttons; it fits the planned street armory (start with a bat, guns are pickups) as a natural carry limit later.
- Cons: one more idea to explain (assigning pockets); swapping to a fifth thing mid-fight takes the stash.

**Gear in every option.** Jetpack, jet wing, wingsuit and parachute are movement, not weapons, and they are already contextual (the air prompt offers wingsuit, jet wing and parachute). Recommended: keep their own keys and touch prompts, and show them in the selector only as status (fuel, available in the air), not as something you equip in place of a gun. J, K and L stay as drone shortcuts.

**Recommendation: D, pockets and stash.** With 20 things carried no single-gesture picker stays quick, and in a fight players use three or four of them. Pockets make that switch one key or one tap with nothing covering the screen, the phone layout comes out cleanest, and the stash is B's grid, so it also covers "show me everything". B on its own is the fallback if we want the smallest build. A is the closest to a wheel; C is the most original but breaks in vehicles and costs the most.

**Owner's pick: C, holsters.** The recommendation above was D; the owner chose C. Its two weak spots are handled as follows.

**Status (`holster-selector`, built).** Client only, no protocol change: picking goes through the existing select path (`input.select`, `combat.equip`).
- `client/src/holsters.ts` holds the rules: the seven holsters, which weapon is worn where, the 45 degree flick sectors (straight down picks nothing), what each mode allows, and `FlickPicker`, a sprung virtual stick fed by mouse movement. A push past 55 px picks the holster it points at; the stick springs back by itself, and the next push the same way steps to the next thing in it. The first flick into a holster skips the weapon already in hand.
- `client/src/holster-ui.ts` draws it as plain DOM in the lobby's look (no draw calls). Hold Tab: the camera comes in 30% on foot, the cards sit in two columns and the pack above, and each card has a callout line to where it's worn, from the avatar's bones projected each frame (`holsterAnchors` in main.ts: spine for the back, neck for the pack, right upper arm, right thigh and pelvis, right hand, left forearm, spine and left upper arm for the chest rig). Letting go of Tab draws the pick. While it's open the mouse flicks instead of turning the view (`InputSampler.lookSink`). The number keys, Q, F and J/K/L still work.
- **Phone:** a WEAPONS chip with the weapon in hand sits over the ammo. Drag from it onto a weapon and let go, or tap it and then tap a weapon. A tap anywhere else closes it. The MORE panel's slots are unchanged.
- **In a seat** (car, boat, passenger) the body is hidden, so it opens in compact mode: just the hip and chest rig, beside the crosshair, with no body lines, and only the window weapons (sidearm, grenade, Molotov; shared `drive-by.ts`). It's off in aircraft (the number keys move seats there), flying a drone, in a wingsuit, at a tank's or HIMARS's guns, seated at the casino, with the map open, and with the mortar laid.
- **Gear:** the pack holds the jetpack, if owned. Picking it switches it on or off, as V does (`GearUi.switchItem`). The wingsuit, jet wing and parachute stay contextual in the air.
- The desktop slot row above the ammo now just reads TAB HOLSTERS.
- The icons are game-icons.net (CC BY 3.0, by Lorc, Delapouite and Skoll), inlined in `client/src/weapon-icons.ts` and credited in CREDITS.md and on the credits screen.
- `window.__game.holsters` (open and pick) and `holsterFlick(id)` are for tests, since headless browsers have no pointer lock.
- Draw from the holster (`client/src/draw-pose.ts`): on a switch the weapon starts where its holster wears it (the long guns slung across the back, tubes up the right shoulder, pistols muzzle-down on the right hip, the remote at the left wrist, charges in a chest pouch) and comes up into the hold over 0.45 s, the right hand on it first and the left joining past halfway. Every player sees it (it runs off the weapon change in snapshots). `__game.drawAge` freezes it for screenshots. Throwables keep their own pose.
- Ammo on every card: the snapshot carries the recipient's own magazine counts that changed (a mags section after the drones, protocol 114, `room.magsFor`), so each tile shows its rounds (fuel as a percentage, spares after a slash in zombie rooms) and the lit card reads "SHOTGUN · 5 / 5".

**Status (`weapon-selector`, #718, built; replaces the holsters).** Client only, no protocol change: picks go through the same `input.select` / `combat.equip` path. The holsters' radial, callout lines and camera move are gone; the draw-from-holster animation, per-tile ammo, seat mode and the phone chip stay.
- `client/src/weapon-select.ts` holds the rules, pure and tested: `CATEGORIES`, seven numbered columns by weapon type (1 Pistols: sidearm; 2 SMGs; 3 Rifles: carbine, sniper; 4 Heavy: shotgun, LMG, RPG, Stinger, flamethrower, mortar; 5 Melee: fists, bat, sword; 6 Throwables: grenade, Molotov, C4, mine; 7 Gear: jetpack, camera drone, bomb drone, robot dog). Every weapon is in exactly one column (a test). A new weapon (the gun store, #729) goes at the end of its type's column so learned numbers don't move. The sniper sits with the rifles, not Heavy as the ticket first listed, since that's where players of the genre look for it.
- What's shown reads the snapshot's `owned` bitmask, so anything granted by the server (pickups, police drops, gun-store buys) appears lit with no extra wiring. Weapons not carried stay in place, dimmed; picking one says NOT CARRIED and draws nothing.
- `client/src/weapon-select-ui.ts` draws it as plain DOM (no draw calls). Hold Tab: a number picks a column, the next number a weapon in it, or mouse flicks (`FlickStick`, a sprung virtual stick fed by mouse movement while open) step the highlight round the grid; it opens on the weapon in hand; letting go of Tab draws the highlight.
- **Number keys with the menu closed** jump to a column and, pressed again, cycle through what you carry there (`cycleIn`; the jetpack is skipped, V switches it). A press before the server has drawn the last pick cycles on from that pick. The old 1-0, minus, equals and ] direct mapping is gone. In a crewed aircraft (Black Hawk, `seatKeys`) a number is still a seat (1 is the first). Q, F and J/K/L are unchanged.
- **Phone:** the WEAPONS chip over the ammo opens the grid. Tap a weapon to draw it; tap a column heading or a dimmed weapon to look at it; drag from the chip onto a weapon and let go to draw; tap outside to close. Tiles are 44 px tall.
- **In a seat** only the Pistols and Throwables columns show, with only the window weapons (sidearm, grenade, Molotov). Off in the same places the holsters were (aircraft, drones, wingsuit, tank or HIMARS guns, casino seat, map, laid mortar).
- `draw-pose.ts` now owns where each weapon is worn on the body (`wornAt`), which the draw animation starts from.
- Tests: `weapon-select.test.ts`, `e2e/weapon-select.spec.ts` (desktop numbers, flicks and release; phone tap and dimmed tap). `__game.weaponSelect`, `selectStep(dx, dy)` and `drawWeapon(w)` are for tests.

### Submarine and diver scooter (spec, not approved to build)

The owner's ask from 2026-12-04: a vehicle for going deep fast, so the far dive sites are worth the trip. Specced first; nothing here is built until the owner says go.

**The problem it solves.** Everything worth diving to is 300 to 420 m from the East Quay rental desk (93, -426): the shipwreck (-60, -680) about 300 m, the bubble vents about 320 m, the debris field and sunken plane (east of the shelf, z -205) about 300 m, the Arches (west wall) about 410 m. A finned diver swims 4.3 m/s (`SWIM_SPEED` × `FIN_BOOST`), so that's 70 to 100 s of holding W each way, and a boat gets you over the site but not down to it.

**Recommendation: build both, scooter first.** They do different jobs and the scooter is much cheaper.
- The **diver scooter** (a handheld DPV, like a Seabob) is solo, rides on the swim simulation we already have, fits through the wreck's corridors, the Arches' tunnel and the planned cave system, and costs almost nothing on the server. It alone fixes the "too far" problem.
- The **submarine** is the multiplayer showpiece: three seats, a dome you see your friends through, floodlights in the dark at 59 m, and a diver taxi (lock out at the site, swim in, climb back aboard). It's a new kind of vehicle (true 3D movement under water), so it's three to four times the work.

#### S1. Diver scooter

**What it is.** A yellow handheld scooter, bought once as gear (like scuba, `shared/gear.ts`) at the East Quay rental desk. Like the scuba set it comes out by itself in the water and stows on land; the gear switch (U, or the gear button on a phone) turns it off. Price $600 (tunable in `GEAR_INFO`).

**Handling** (in `shared/swim.ts`, so prediction and the server already match):
- Holding the motor pulls the diver along the camera's aim, pitch included, at **8 m/s** under water (about twice a sprinting swimmer; a real Seabob does about 5.5 m/s), reaching it in about 1.5 s, and 5 m/s across the surface. Letting go coasts to swimming speed over about a second.
- Steering is the camera, as swimming is now; the swimmer's body already pitches toward the dive direction (#697) and lies flat behind the scooter.
- Rise and dive (the swim buttons) still work, added to the aim.
- **Battery:** 4 minutes of motor time, shown as a bar beside the air gauge. It recharges at the rental desk or the East Quay fuel dock, and slowly (a tenth of the rate) while stowed on land. An empty scooter just stops pulling; it never strands you, since you can still swim.
- While the motor runs both hands are on it: no firing. Let go and the speargun works as now.
- Without scuba you still have only 25 s of breath, so the scooter makes scuba the natural pairing without forcing it.

**Controls.**
- Desktop: hold Sprint (Shift) under water to run the motor. No new keys.
- Phone: the left floating joystick steers as it does for swimming; a **SCOOT** hold button takes SPRINT's place while the scooter is out (`touch-controls.ts`), and prompts go through `input-hints.ts`.

**Collision.** It is still a swimmer, so it uses the swimmer's collision: seabed, drop-off rocks (`rockTopY`), the wreck's decks and deckheads (`wreckFloorY`, `wreckCeilingY`) and the Arches. One fix is needed: at 8 m/s a 30 Hz step is 0.27 m, close to the wreck's 0.3 m shell plating, so the swim move substeps (at most 0.15 m a step) when it's faster than a swimmer. A unit test drives a scooter into every wreck wall at full speed.

**Multiplayer.** Solo, one rider. Others see it: two bits in the snapshot's swim flags (scooter out, motor on) for the model, the spinning prop and its bubble trail. That's a protocol bump with a round-trip test. Towing a second diver (they grab your fins) is an open question below.

**Server cost.** Nothing measurable: the same swim step, plus a battery number per player on the `PlayerState` (per session, not saved; owning the scooter goes through the gear locker like scuba).

**Assets and perf.**
- Model: "Sea Scooter yellow" by ivomiguelratinho on Sketchfab, CC BY, 9.5k triangles, game-ready (https://sketchfab.com/3d-models/sea-scooter-yellow-5211b09ea3c54fdeb94e65499b423e24). Simplify to about 4k (LOD0) and 1k (LOD1), 512 px textures.
- Loads on first sight or first purchase, never in the first download (Medium first download unchanged).
- Drawn within 60 m only, held by divers who are already under the water's view cull, so it adds nothing at the Low perf positions. Under 2 draws each.
- Sound: an electric whine pitched by speed and a bubble wash, CC0 (freesound) or recorded clips, credited in `CREDITS.md`.

**Size:** small. One PR, about 2 to 3 days of thread work: swim changes + tests, gear entry, client model and prop, HUD battery bar, touch button, sound, screenshots in the real game.

#### S2. Submarine

**What it is.** A small three-person submersible with a clear dome at the front, a tourist and research sub like a Triton 3300/3. Hired at a new berth on the East Quay marina jetty, on the same rules as the jet ski rentals (`server/src/marina.ts`): **$250 fee plus a $500 deposit** on boarding, the deposit back when you bring it within 10 m of the berth, taking it without paying counts as theft seen by the attendant, and an abandoned sub returns to its berth after 180 s with nobody near. One sub per room by default (a `Room` option, `subs`), more for bigger rooms.

**Handling** (new `shared/sub.ts`, beside `boat.ts` and `heli.ts`; ported style, not physics-engine driven):
- Top speed **7 m/s** (about 14 kn; a real tourist sub does 3 kn, which would make this pointless), astern 2 m/s, reaching full speed in about 5 s. The shipwreck is about 45 s from the marina.
- Yaw from the stick, rate settling like a boat's rudder but with no speed needed (thrusters turn it on the spot).
- **Depth** is ballast plus planes: rise and dive set a vertical speed up to 2.5 m/s, and at speed the bow pitches up to 20 degrees toward it. Let go and it holds depth (neutral buoyancy), which is what makes it easy to drive.
- At the surface it floats with the dome just out, rolling with the swell like the boats (`bay-water` `heightAt`), so you can board from the jetty or a boat. It can go anywhere the sea goes, down to the deepest floor (`DEEP_DEPTH`, about 59 m). No crush depth: the whole sea is the play space.
- Soft bumps on the seabed, rocks and wrecks: speed along the contact normal is killed and the hull scrapes (sound, sparks of silt), no damage under 4 m/s.

**Controls.**
- Desktop: W/S throttle, A/D turn, Space rise, C dive (the swim keys, so a diver already knows them), mouse orbits the camera, F toggles the floodlights, E to get out.
- Phone: left joystick (throttle and turn, as boats drive now), the RISE and DIVE buttons the swimmer has, a LIGHTS button and EXIT. Right half drags the camera.
- Camera: third person behind and above. A **dome view** (from the pilot's eye, looking out through the glass) toggles with the view key; it's the money shot with the mantas and the whale shark, and cheap because the hull's own interior is the dome cockpit only.

**Seats.**
- Seat 1 pilots. Seat 2 runs the **searchlight** (aims a narrow beam with the camera; the pilot's floods are wide and short) and has a sonar ping that marks nearby finds and sea life on the HUD for a few seconds. Seat 3 rides and looks. The holster selector stays off in the sub (no weapons).
- Seats go through the existing vehicle seat path (aircraft already have several seats), sized from the vehicle, not a player count.
- **Getting out under water:** E locks you out as a swimmer just behind the dome, with scuba on if you own it (and full breath if not). Swim back within 2 m of the hatch and E climbs back in. This makes the sub a diver taxi to the wreck, the vents and the caves.
- Inside, breath refills. A sub that's destroyed (see below) dumps everyone into the water at its depth.

**Collision.** The sub is about 5 m long and 2.5 m wide: a capsule in `shared/sub.ts`.
- Seabed (`seabedY`, `deepSeabedY`), drop-off rocks and outcrops (`rockTopY`), the Arches' rock (coarse boxes from `ARCH_BOUNDS` plus the existing arch floor and ceiling queries), the wreck's hull from outside (coarse boxes from `shipwreck.ts`'s dimensions), the debris field's plane and containers, bridge piers and columns, quay walls, and other hulls (boats and subs) with the soft impulse boats use.
- **It is too big to enter the wreck, the Arches' tunnel or the caves on purpose.** The sub gets you there; the scooter or your fins get you in. The cave thread should leave its entrances under 2.5 m.
- Sea life swims around it (the fish already avoid obstacles by distance); sharks can bump it but not bite through.

**Damage and police.** It has health like the boats. Explosives (RPG, grenades, C4, mines, aircraft rockets) and rams damage it; bullets from above don't reach it once its dome is 1.5 m under. Destroyed, it sinks as a wreck and clears after the usual wreck timer. Under water it's hidden from police like a diver (`HIDDEN_DEPTH`), which makes it a natural tool for the drug-drop smuggling run (a hook for that thread, not built here).

**Lighting.** No new lights joining the scene (the point-light pool rule; `lightKeyChanges` must stay 0). The floods and the searchlight are emissive lenses plus an additive beam cone drawn in water fog, like the car headlamps (`car-lights.ts`); on High the nearest sub's searchlight gets the one pooled spot, as the nearest car's headlight does now. Below about 30 m the water's absorption already darkens the scene, so the beams carry the look.

**Netcode.** A `VehicleState` with `model` = `VehicleModel.Sub` (11), predicted for the pilot like boats and aircraft. It needs `y`, `vy` and pitch on the wire, which aircraft already send, so it reuses those fields and their quantisation. Protocol bump with a round-trip test, a Playwright test with two clients (one pilots down to the wreck, the other rides in seat 2 and sees the same depth without snapback), and the `full-ci` label.

**Server cost.** One more vehicle. Parked or empty it is static and costs nothing; driven, one step is the handling math plus about six cheap analytic or grid lookups (seabed, rocks, coarse boxes). Estimated under 0.05 ms a tick, to be measured with `pnpm perf:server` before merging, since the 0.5 CPU tick is a hard budget.

**Assets and perf.**
- Model, first choice: "Atlantic Explorer Submarine" by JosephWPugsley on Sketchfab, CC BY, 120k triangles (https://sketchfab.com/3d-models/atlantic-explorer-submarineglb-f1645a6ec3b54e81aed7b2c105cdd6e2): a yellow research sub with a front dome, floodlights and a roll cage, which reads well in murky water. Fallback: "Submarine" by IrisProcess, CC BY, 89k (closed hull, no dome, so no dome view). Both need a look in the real game before choosing.
- Cut to about 20k triangles LOD0, 6k LOD1, 1.5k LOD2; strip everything inside except the dome cockpit; three materials (hull, glass, emissive lamps) so it's 3 draws; 1k textures as KTX2.
- Lazy: it loads when the camera comes within 150 m of a sub, never in the first download. Medium first download unchanged (only about 0.65 MB of headroom is left, so this matters).
- **Low triangles:** the berth is on the East Quay jetty, so the perf positions that see the marina could see it. On Low it draws LOD2 (1.5k) past 40 m and nothing past the marine draw distance, so the worst Low view gains at most about 1.5k. `perf/slice.spec.ts` is re-run with the sub parked to prove it.
- Rider: the seated pose the boats use, placed in the dome; hidden in seats the glass doesn't show.
- Sound: a thruster hum pitched by throttle, a ballast blow on a fast rise, hull scrape, and the sonar ping. CC0 sources, credited.
- The water hull mask (`water/hull-mask.ts`) covers it at the surface so the sea doesn't draw inside the dome.

**Size:** medium to large. Two or three PRs, about a week of thread work: (a) `sub.ts` handling, collision and tests; (b) server berth, rental, seats, lock-out, damage, protocol, e2e; (c) client model, lights, dome view, HUD, touch controls, sound, perf checks and screenshots.

#### Open questions for the owner

1. **Buy or rent the scooter?** Specced as bought once ($600) like scuba. Renting ($40 plus deposit, back at the desk) fits the jet skis but is a chore for a small tool. Recommended: buy.
2. **Speeds.** Scooter 8 m/s and sub 7 m/s are game speeds, two to five times the real ones. The jet ski precedent (36 m/s) says fast is fine; say if you want them faster.
3. **One sub per room** to start, or one per four players?
4. **Weapons on the sub.** Specced unarmed. A torpedo or a harpoon would make it a combat vehicle and invite sub-versus-boat fights; that's a bigger balance question, so it's left out.
5. **Towing a buddy on the scooter.** A second diver could hold on (both move at 6 m/s). Cheap to add later; left out of S1.
6. **Zombie rooms.** Both are specced for every room; say if zombie rooms should skip the sub.

**Build order if approved:** S1 scooter (one PR), then S2a, S2b, S2c. S1 is independent of the cave and smuggling threads; S2's collision rule (nothing over 2.5 m wide fits a cave or the wreck) should be agreed with the cave thread before either merges.

### Drug-drop smuggling run (built, PR open for testing)

The owner's pick from the ocean ideas (2026-12-04, idea 2): a plane drops packages into the sea and players race to grab them before the police boats arrive. The owner said go on 2026-12-04 with the proposed answers below; it's built on `smuggling-run` and held unmerged so the owner can test it with the other ocean features.

**The loop**
1. **Warning.** About every 8 minutes in a free-roam room (the first one 3 minutes after the room opens), everyone gets a HUD banner: "Drop incoming: a plane is coming in low off Lantern Point". The drop zone shows on the minimap and the full map as a pulsing circle about 120 m across. The plane arrives 30 s later.
2. **The drop.** A twin-prop plane flies a straight line across the zone at about 120 m, low enough to see and hear from the shore, and pushes out 6 packages over about 6 s. Each falls on a short chute and splashes down. 3 are **floaters**: taped bales lashed to an orange float, bobbing on the swell with a blinking strobe. 3 are **sinkers**: they go to the seabed, which the zone picks at 8 to 25 m deep so a swimmer can reach them, and leave a short trail of bubbles at the surface for a minute so divers can find them.
3. **The race.** Anyone can take a package by touching it: a swimmer or diver within reach, or the driver of a boat or jet ski passing over a floater. There's no button, like cash bags and reef treasure, so phones need nothing new. The server decides who got there first. If two players reach the same package on the same tick, the nearer one gets it, and on a tie the lower id does.
4. **Police.** 60 s after splashdown, two police boats from the existing marine unit (`PatrolBoats`) head to the zone, and anyone carrying a package is their suspect. Carrying puts you at **at least 2 stars, plus one per extra package (most 4)** while you hold them, so the ordinary pursuit takes over on land too: cruisers, officers and the helicopter.
5. **The buyer.** Holding a package shows the buyer on your map: a man waiting in a speedboat at one of two quiet spots, picked per drop (proposed: the end of East Quay Jetty and the seawall below Sunset Overlook). Get within 6 m of him on foot, swimming or in a boat and the deal happens by itself: "Sold 2 packages: $3,000". Proposed price is $1,500 a package. **He won't deal while the police are in pursuit** (contact in the last 1.5 s): lose the chase or get out of sight first.
6. **Losing it.** A carrier who dies drops every package where they fell. In the water it floats or sinks as it would have, and on land it lies on the ground, so other players can kill a carrier and steal the load. A package nobody takes is gone 4 minutes after splashdown, and the zone circle clears when the last one goes. A player who leaves the room loses theirs.

**Controls (desktop and phone).** No new keys or buttons: taking and selling happen on contact. HUD lines are plain text and name no key: "Package taken (2 held). Sell them to the buyer, marked on your map", "The buyer won't deal while the police are on you", "Drop missed: the packages are gone". Any later prompt goes through `input-hints.ts`.

**What players see**
- The plane: engines heard from about 600 m, the chutes opening, a splash (the existing water-impact effect) as each package lands.
- Floaters bob with the swell (`heightAt`) and blink a strobe made from an emissive sprite, **not a light**, so the fixed light pool isn't re-keyed.
- A carrier wears a taped duffel on their back (reusing `heist-bags.ts`), so other players can tell who to chase.
- Map: the zone circle while packages are live, a plane marker while it's flying, and the buyer's marker for carriers only.

**Server and network**
- `server/src/smuggling.ts`: a `SmugglingRun` owned by the `Room`, built from options (on in free roam, off in zombie rooms; the period and price are parameters so tests can shorten them). It keeps the schedule, the plane's path, each package (position, floater or sinker, land tick), and the carriers' counts. Packages are plain points checked against players each tick while a drop is live (at most 10 players by 6 packages), with no Rapier bodies, so nothing extra needs disposing beyond the object. Seabed heights come from shared `seabedY`, and the zone is picked by the room's seeded RNG from open water inside `BAY_BOUNDS`, off the shelf edge, clear of the casino pocket.
- Hooks into existing systems: `economy.give` for the payout, police heat (a new `smuggling` floor on stars while carrying, not a one-off crime), `PatrolBoats` gets a "patrol to point" order, the existing death drop, and room disposal.
- **One new message type**, `Smuggle`, sent to the room only when something changes (warning, drop, take, death drop, sale, expiry) and to a player on join. It carries the phase, the zone, the plane's start point, heading, speed and start tick (the client flies it from the tick, so it needs no per-tick updates), each package (id, position, floater or sinker, land tick) and the carriers (player id and count). It's about 30 bytes plus 12 a package, has its own codec in `shared/net` with a round-trip test, has no strings (the HUD text is client-side), and **doesn't touch the 15 Hz snapshot**. It needs a protocol bump; the sibling ocean threads are bumping too, so whoever merges later takes the next number.
- The buyer is server-side state, not a pedestrian, so he can't be killed or carjacked in the first version.

**Assets**
- **The plane** is the only download: a CC0 or CC BY twin-prop model (a Cessna 310 or Beechcraft Baron class plane) from Sketchfab, LODs through the pipeline, about 0.5 to 1 MB, fetched only when a warning starts, so it **stays out of the 15 MB first download**. The sunken plane scan is too fouled to fly, and the Little Bird is a helicopter. If nothing good and free turns up, the fallback is the Little Bird flying the drop.
- Packages, floats and chutes are built in code (a taped box, a cylinder float, a cloth quad), one instanced draw each, with nothing to download.
- Plane engine: a CC0 prop-plane loop from Freesound, credited in `CREDITS.md`.

**Performance**
- Draw calls: the plane (1 to 2, only while it's in view during a drop) plus 3 instanced draws for packages, floats and chutes, only near the zone. Nothing is added to the spawn view, so the draw-call gate and the 800k Low triangle budget at spawn don't move. The plane's Low LOD is aimed under 5k triangles.
- Server: one loop over players times packages while a drop is live, and nothing between drops. The tick budget at 0.5 CPU is checked with the room perf test.
- Memory: the plane model is released when the drop ends (`releaseClone`).

**Tests**
- Vitest (shared and server): the schedule, the first-to-grab rule including the same-tick tie, the star floor while carrying and its release on sale or death, the death drop (in water and on land), the buyer's refusal during a pursuit, the payout, expiry, zombie rooms having no drops, room disposal, and the codec round trip.
- Playwright: two real clients. A drop is forced near both, one takes a package and the other sees it vanish and sees the duffel on them.
- Screenshots in a headless browser: the warning banner, the plane overhead, a floater and a sinker in the water, the map with the zone and the buyer, and the duffel on a carrier.

**Rough size.** One PR, about 1,500 lines with tests: shared rules and codec (about 300), server (about 400), client (about 600: the plane, packages, HUD, map and duffel), and the tests. About a day of thread work, plus finding the plane model.

**Open questions for the owner** (each has a proposed default that will be built if there's no answer)
1. **Players with police switched off.** Proposed: taking a package switches police on for you until you sell or lose the load, and the HUD says so. Otherwise the run has no risk for half the room. The alternative is that only the police boats chase carriers, whatever their setting.
2. **Price and pace.** Proposed: $1,500 a package, 6 a drop, every 8 minutes, packages gone after 4 minutes.
3. **The buyer won't deal during a pursuit.** Proposed yes, because it gives the chase a point. Without it the run is grab and drive straight to the dock.
4. **Zombie rooms.** Proposed off.
5. **The plane.** Proposed a twin-prop from Sketchfab, falling back to the Little Bird. Should players be able to shoot it down (a Stinger lock, so the drop comes early and scattered)? Proposed not in the first version.

**Status (`smuggling-run`, built).** Every proposed answer above was taken.
- Shared rules in `shared/smuggling.ts` (timings, `planDrop`, `pickDropZone`, `packageY`, `carryHeat`, `buyerSpots`); the `SmuggleState` message (type 36, `net/smuggle-codec.ts`), protocol 120. Server in `server/smuggling.ts` (`SmugglingRun`, owned by the room); `PatrolBoats.guard` sends two boats to circle the zone, and they chase the first wanted swimmer or boat they see.
- Client: `smuggle-view.ts` (the plane, instanced bales, floats, chutes and strobes, the buyer's speedboat added to the boats and the buyer to the pedestrians), `smuggle-hud.ts` (the lines), live markers in `map-ui.ts` (the zone's pulsing ring, the plane, the buyer for carriers; the buyer becomes your waypoint while you carry), and `audio/plane-drone.ts` (a synthesised twin-engine drone with Doppler, so no recording to license). Carriers wear the heist duffel.
- The plane is a Cessna 421 Golden Eagle (CC BY, Sketchfab), cockpit removed, 14k triangles at LOD0 and 5.6k at LOD1, 0.14 to 0.22 MB, fetched at the first warning, so it's not in the first download.
- Knobs: `SMUGGLING=0` turns drops off (Playwright sets it, so no spec meets a plane, except `e2e/smuggling.spec.ts`, which forces one for two players); `SMUGGLE_AT=x,z,seconds` forces a drop over a spot that long after a room opens (screenshots).
- Not done: no bubble trail over sinkers, the propellers don't spin (the model's are merged into the airframe), and the buyer's boat has no collision (it's drawn by clients only).

### Fish market: sell your catch (built)

The owner's pick (2026-12-04): a fishmonger on the docks buys speared fish by species and size, so marlin and bluefin become prizes. **Built** on branch `fish-market` with the recommended answers: spearing pays points only, the bag is lost on death, a haul is carried alone and slows you, one stall on the East Quay jetty head. Differences from the spec: a hauler can't dive (the client strips the dive button, as it strips sprint) but can still float, and the "hauling" list rides the fish market's own state message to everyone (types 33 and 34, protocol 120) rather than a snapshot bit. Code: `shared/fish-market.ts`, `server/fish-market.ts`, `client/fish-market-ui.ts`, `client/fish-stall-view.ts`.

**Today.** Spearfishing pays cash the moment a fish is landed (`server/src/spearfish.ts` `cast()`: `catchCash(points)`, about a dollar for every ten points), plus points, a streak and a bounty species that rotates every three minutes. The species table already carries what a market needs: `sizeCm`, `weight` (`fishWeightKg`), `rarity` and `pricePerKg` (the "future market" column in `docs/FISH.md`). The `Catch` record has the species, length and a trophy flag. Nothing is carried: a fish is gone once speared.

**Gameplay loop**
1. Spear a fish. It goes into your **catch bag** (a stringer on your belt) instead of paying out. Points, streak, bounty and the "Speared!" banner stay as they are: points are the score, cash now comes from selling.
2. The bag is limited, so you choose what to keep. Capacity is **60 kg or 8 fish, whichever comes first** (tunable constants). A bluefin (about 78 kg) or a marlin (about 177 kg) is bigger than the bag, so a prize fish is a **trophy haul**: it is carried alone, slung over the shoulder and slowing you a little, and you can't dive with it (the "heavy" rule below). Full bag: the spear still fires, but the new fish is refused with "Bag full, sell your catch" and stays in the water.
3. Surface, swim or boat to the fish market, walk to the stall and sell. A sale pays by species and size, shows a **receipt** line by line, and highlights trophies.
4. Dying drops nothing at first (decision below), but the bag is lost on death or leaving the room. That is the risk: sharks, and the long swim back with a full bag.

**Pricing.** `price = round(kg * pricePerKg * RATE * quality)`. Weight comes from `fishWeightKg(kind, lengthCm)` (the same value on server and client). `quality` is 1.0, plus a **trophy** bonus (the fish is at or above `TROPHY_SCALE`, +50%), plus a **bounty** bonus (+100% while the fish's species is the rotating bounty, matching the reef's existing double). Stall prices also swing: a **demand** that drops 8% for each fish of one species you sell in a row and recovers over a few minutes, so dumping twelve snappers pays less than a mixed bag. Raw numbers from the table with `RATE = 1` (typical size, no bonuses):

| Fish | Size | Weight | Pays |
|---|---|---|---|
| Snapper | 45 cm | 1.5 kg | $21 |
| Coral fish | 58 cm | 4.7 kg | $19 |
| Mackerel | 80 cm | 5.1 kg | $56 |
| Grouper | 80 cm | 8.2 kg | $147 |
| Amberjack | 100 cm | 15 kg | $195 |
| Yellowfin tuna | 125 cm | 38 kg | $839 |
| Marlin | 300 cm | 177 kg | $2,484 |
| Bluefin tuna | 160 cm | 78 kg | $4,669 |

Two things to settle (see open questions): the tuna prices dwarf spearfishing's old payout (a yellowfin was about $32), so `RATE` is set so a yellowfin pays about $150 and a marlin about $1,000 to start, and **marlin's `pricePerKg` of 14 is low next to bluefin's 60** (a marlin should be the bigger prize). Proposed retune: marlin 30, bluefin 40, so the two trophy species land near $5,300 and $3,100 unscaled. Prices are one table, so this is a number change.

**Controls**
- **Stall:** walk up to the counter and a prompt appears, "Press E to sell your catch (3 fish, 12.4 kg)", through `input-hints.ts` (`pressHint`; a phone shows a "SELL" button chip in the action slot, like the bar's order button). E opens the **sale panel**: a receipt of your bag, one row per fish (name, cm, kg, price, a trophy star), the total and two buttons: **Sell all** and **Keep trophies** (sells everything but marlin and bluefin, for people who want to keep one for a future mount or display). Enter or tap Sell all confirms. A phone gets large tap rows; no key is needed.
- **Bag:** a small fish-count chip next to the ammo ("3/8 fish · 12 kg"), phone and desktop, only while the bag has something in it. No menu to manage it; selling is the only way out. No drop key in v1.
- **Heavy fish:** hauling a trophy makes the player walk at half speed and unable to dive below the surface (they can float and swim on top, like a body in tow). Phones need no new control for this.

**Server and network design** (Online-ready rules apply)
- `server/src/fish-market.ts`, a room-owned `FishMarket` like `Drinks`: per-player bag (`FishBag`: array of `{ kind, lengthCm, trophy, bounty }`, capped), per-species demand, the stall's service zone check (`shared/fish-market.ts`: the zone, `FISH_BAG_KG`, `FISH_BAG_COUNT`, `RATE`, `fishPrice(...)`, `saleTotal(...)`), disposal through the room.
- **Spearfishing change:** `cast()` calls a hook `store(id, catch)` instead of `give(...)`. If the bag refuses it, the spear still kills nothing: the fish is not marked speared, so it stays. The tally keeps `points` and `catches`; `cash` in the `Catch` banner becomes the fish's sale value ("worth about $140") so the banner still teaches the price.
- **Wallet:** the sale pays through the existing economy hook (`give`, reason "fish market"), so persistence and the cash display are unchanged. Nothing is saved to accounts in v1: the bag is session-only.
- **Messages:** one pair, appended to the codec at the next free type, with a round-trip test and a protocol bump (`FishMarketAction` client to server: sell all / keep trophies; `FishMarketState` server to that player: the bag, demand multipliers while at the stall, and the last receipt). The state goes to the player only when the bag or the sale changes, and the bag's contents ride in event messages, not the 15 Hz snapshot (no strings there). The snapshot gets one bit per player ("hauling a trophy") so other players see the fish on their shoulder. The server checks the zone, a living player, not in a vehicle, then sells what the *server* holds; the client never sends prices or fish.
- **Tick cost:** nothing runs per tick except the demand recovery, folded into the existing one-per-second step. No database or network calls in the tick.
- **Death and leaving:** the bag clears on death, on leaving the room and on a room change.

**Assets and the stall**
- A **fishmonger stall** on the East Quay jetty head next to the rental shack, the water side, so it is the first thing a diver sees when they climb out. Built in code from the kit's parts: a striped awning, a crushed-ice counter with a few whole fish laid out (reusing the existing fish GLBs, shared geometry, no new models), a hanging scale, a chalkboard price list that reads off the live price table (a canvas texture), crates and a hook rack where a hauled trophy hangs on a sale. A fishmonger ped posts behind it (the marina's `Post` pattern), gives the receipt line a voice bubble, and can be robbed like a shop clerk (reuse `shop-clerks`: a small cash drawer, 1 heat).
- A second stall on Harbor Key's docks (a later option, not v1) would reuse the same service zone data with a second row.
- Map: a `mapPois` entry "Fish market" on the jetty (`shared/world/map.ts`).
- Sound: ice scoop, a till bell on a sale, a bigger fanfare line for a trophy. No new licenses expected (free CC0 samples; each added one recorded in `CREDITS.md`).

**Performance.** The stall is a few dozen merged draws and has no lights (the fixed point-light pool must not change, `lightKeyChanges` stays 0). It builds only within about 60 m of the jetty and tears down with the world session. The Low tier already sits near its triangle budget (about 800k at spawn), but the jetty head is out of view from the spawn, so it is gated like the other sea and jetty content (`#636`): the stall counts only where the camera can see it. No budget is raised. A cut elsewhere pays for anything that does enter the Low spawn view. The server cost is a bag per player and a table lookup per sale; the message is rare.

**Tests**
- Shared: `fishPrice` and `saleTotal` across every species and size (monotonic with length, trophy and bounty bonuses, demand decay), the zone, the codec round trip.
- Server: a catch lands in the bag, a full bag refuses and leaves the fish alive in the water, selling pays the wallet once, a double sale does nothing, selling away from the stall is refused, a dead or in-vehicle player can't sell, the bag clears on death.
- E2E: two real clients, one spears a fish (a scripted catch), walks to the stall, sells and sees the cash; the other sees the fishmonger and the haul bit. Screenshots of the stall by day and night, the sale panel on desktop and on a phone, a trophy haul, the "bag full" prompt.

**Open questions for the owner**
1. **Payout while spearing:** keep the small instant cash too, or points only until you sell? Recommended: points only, so the stall is the reason to come back, and the fish are not worth twice.
2. **Economy scale:** the recommended `RATE` puts a yellowfin near $150 and a marlin near $1,000. Is a prize catch worth that much against the other money sources (the bank heist, casino, mansion safes)?
3. **Trophies:** carried alone and slowing you (recommended, it makes a marlin an event), or normal carrying with the bag limit only?
4. **Death:** lose the bag (recommended, with a shark risk) or keep it?
5. **Marlin and bluefin prices:** retune `pricePerKg` (marlin 30, bluefin 40) so marlin is the top prize, as proposed?
6. **Mounts:** should "Keep trophies" lead to a display (a trophy wall at the stall or in a mansion) later? Not in v1.
7. **Where else:** only the jetty stall to start, or a second stall on Harbor Key too?

**Rough size.** About two to three days for one thread: shared module, codec and protocol bump (half a day); the server `FishMarket` and the spearfishing hook change, with tests (one day); the client stall, the sale panel, bag chip and phone controls (one day); the e2e, screenshots and fixes (half a day). Medium risk: none to netcode, a small economy-balance call, and the protocol bump will conflict with sibling threads' bumps, so the message type and version are taken last, on a fresh rebase.

### Underwater cave system (the owner's pick, 2026-12-04. Spec only: not built until the owner says go)

A dark, branching tunnel network bored into the reef wall, separate from the Arches' one tunnel. You swim in from the wall face, find your way with a dive light past dead ends and squeezes, catch your breath in air pockets, and reach a chamber at the back with a stash in it. It gives the ocean a place to explore that pays off, and it sits next to the other picks (the smuggling run, the fish market, the scooter or sub) without depending on them.

**Where.** The north wall, east of the shipwreck and vents, around x 180, z -580 (water is clearest in the north, and it is about 230 m from the vents and 600 m from the Arches, so the dive sites stay spread out). The wall face drops from about 8 m at the lip to about 60 m. Open question 1 below.

**Shape and route** (about 260 m of passage, all of it in rock that the wall already fills)
- **Two entrances.** The main mouth is a wide opening in the wall face at about 18 m (a free diver can just reach it). A second, narrow chimney comes out on the plateau's lip at 8 m, for a way out that doesn't double back.
- **Main passage.** It runs about 120 m into the wall and slopes down to about 38 m. A guideline (a thin white cave-diving rope on pegs) follows it, so a lost player can always find the way home.
- **Branches.** Three side passages split off. One is a dead end with a small find (a lost diver's gear or a coin pouch). One is a squeeze (about 1.4 m across, so you have to line up) that shortcuts to the back. One loops back to the main passage.
- **Two air pockets.** Each is a domed chamber with trapped air: a still water surface you can come up through, with the rock roof about 2 m above it. One is about halfway along the main passage and one is just before the last chamber.
- **The stash chamber.** At the back, about 42 m deep, there is a larger room with a shaft of light from a crack in the roof, a smuggler's stash (cash crate and a weapon case) and bones for mood.

**How it's built** (the Arches recipe, `shared/sea-arches.ts`, generalised from one tunnel to a graph)
- **Shape.** `shared/sea-caves.ts` defines the network as a graph of nodes (position and radius) joined by tubes, plus domed chambers for the pockets and the stash room. All of it is one seeded SDF with value noise for rough walls. It is pure and deterministic, so the server and every client build the same rock.
- **Mesh.** Naive surface nets, like the Arches, but only in cells within reach of the graph (a shell round each tube), not the whole box. A single mesh of the whole wall volume would cost far more for rock nobody can see. Cell size by tier is the same as the Arches (Low 0.8 m, Medium 0.6, High 0.5). The build is spread over frames with a generator, and it starts only when a swimmer is near.
- **Seabed.** Where a mouth cuts the wall, `deepSeabedY` and the wall mesh have to give way, like `archFloorDrop`. The reef wall's "seabed only goes down" test skips the cut, as it does at the Arches.
- **Collision.** The server builds a lazy Rapier trimesh from the Low mesh when a swimmer comes within reach, per section, so only the parts in use exist. It is freed through the room's disposal path. Swim floors and roofs come from ray probes, like `archFloorY` and `archCeilingY`. You can't swim through a wall, and the camera stays inside the tunnel (camera-collision probes against the same mesh).

**Air, breath and scuba (the honest part)**
- Today the scuba set never runs out (`gear.ts`), and a free diver's 25 s breath ends with being carried up, so nobody drowns. That means **air pockets only matter to free divers.** For anyone in scuba they are scenery.
- **In a cave, "carried up" hits the roof.** The spec changes the rule inside the cave only: an out-of-breath swimmer is carried along the graph toward the nearest air pocket or exit, slowly and with the screen dimming, instead of straight up. Nobody drowns, and the walk is deterministic because it follows the shared graph.
- **Air pockets.** A pocket is a local water surface at a height, inside the chamber's footprint. Swim treats a swimmer whose head is above it as surfaced: they float, and breath comes back at the usual rate. `pools.ts` already gives local surfaces, but only by x and z, so this needs a 3D test (inside the dome, under its roof) added to `swim.ts`, with tests.
- **Decided (owner, 2026-12-04): finite tank air, everywhere.** The scuba set gets a tank that runs down under water anywhere in the sea, not just in the cave, so the pockets are real refills and deep loot is a real risk (idea 8, folded in here).
  - **Tank.** About 5 minutes of air (tunable in `GEAR_INFO`), separate from the 25 s breath. It drains only under water, about 1.5x as fast deeper than 30 m. It refills at about 10x speed at the surface or in an air pocket. A full refill is free; there's no shop step, so nobody gets stranded.
  - **Empty tank.** The diver falls back on their own 25 s breath, then the existing out-of-breath rule (carried up in open water, along the graph to a pocket or exit in the cave). Still nobody drowns.
  - **Wire.** The tank level rides like `air` does, quantised, and only while it isn't full, so a full-tank diver costs nothing extra. It is a snapshot change, so the protocol is bumped (and the PR is labelled `full-ci`, since it touches prediction). Prediction runs the same drain, so the gauge never snaps.
  - **HUD.** A tank gauge beside the breath bar, with a warning pulse and a low-air beep under 20%. It shows on phones too (no new button).
  - **Existing sites.** The shipwreck (43 m) and the Arches (41 m) become timed dives as well. 5 minutes covers either one with room to spare, which the e2e checks.

**Darkness and the dive light**
- **Darkness.** Inside the cave the underwater fog fades to near black within a few metres, and the rock has baked enclosure shade (as the Arches has). Sunlight reaches only the mouths, the stash room's crack and the pockets' surfaces. Both are uniforms driven by how far in the camera is along the graph, so nothing re-keys a shader.
- **The light.** Each diver's light is an ordinary `PointLight` on their head, about 14 m range, picked up by the fixed light pool (`light-pool.ts`): the pool hands its slots to the strongest lights at the camera, so `__game.lightKeyChanges` stays 0. No spot light: any light type other than point re-keys every shader. The beam is an additive cone mesh with drifting specks in it, which makes it read as a torch even though the light itself is round.
- **When it's on.** It turns on by itself inside the cave (and deeper than about 30 m anywhere), so it needs no key and no phone button, and no snapshot bit: every client works it out from the diver's position. Other players' lights show too, up to the pool's slots (Low 4, Medium 5, High 8), nearest first.

**Loot and the reward**
- **Stash.** The stash rides as `Treasure` entries with new kinds (`reef.ts` already sends treasures with a kind and a position), so the snapshot schema doesn't change. Opening it is the existing interact prompt through `input-hints.ts` (Press E, or the phone's interact button).
- **Payout.** It goes through the `Wallet`, like the reef caches and the shipwreck strongbox. The proposal: about $15,000 cash plus a weapon case (a random gun with ammo; in Zombie rooms it gives points instead, so it doesn't skip that mode's progression). Each player can claim it once per refresh, and it refreshes every 20 minutes per room, so a group can dive together without racing. The amounts are open question 3.
- **Small finds.** The dead-end branch and the squeeze have small finds ($500 to $2,000), on the same refresh.

**Around it**
- **Map.** A `mapPois` entry (Reef kind, sea): "Blackwater Caves, 18 m down, bring a light". The name is open question 4.
- **Sea life.** Sharks never go inside (as with the shipwreck). There are morays in a couple of alcoves (`morays.ts`) and a few cosmetic fish at the mouth. Add the site to `HAMMERHEAD_SITES` (circling outside, not inside).
- **Phone.** It needs no new controls: dive and rise, the floating joystick and interact all exist. The light is automatic.

**Network and server**
- **Network.** There's no new message and no snapshot change. Treasures carry the stash, the light comes from position, and breath already rides in the snapshot.
- **Server.** The SDF mesh is prebuilt at boot like the Arches, an estimated 1 to 3 MB of memory (to be measured: the 512 MB box is the limit). The trimesh exists only while someone is inside. The out-of-breath walk is one graph lookup per swimmer per tick, only for swimmers inside. No database calls in the tick.
- **Rooms.** All state (stash claims, refresh timers, trimesh) belongs to the `Room`.

**Performance**
- **Download: about 0 MB.** The rock is generated in code with the already-loaded `reef-rock` material. The rope, pegs, crate and case reuse kit pieces and existing models. Bones need one small CC0 model (under 100 KB) or are left out.
- **Triangles.** About 20k to 40k for the whole network at Medium cell size (260 m of tube about 15 m round), drawn only near the site. The wall's worst spot today is about 645k on Low, so there's room under 800k. Spawn is unchanged because it lazy-loads.
- **Draw calls.** About 6 (rock, rope, finds, beam cones, specks, light shaft). The vertex buffers stay under 8 (a unit test counts them).

**Tests**
- **Unit.** The SDF is solid round the graph and open along every tube. Every node is reachable from both entrances. The pockets' surfaces sit under their roofs. Breath comes back in a pocket. The out-of-breath walk ends at a pocket or an exit. The mesh winding faces in. The trimesh is freed on room dispose.
- **e2e.** A diver swims the main passage on the scripted path, surfaces in a pocket, opens the stash, and a second client sees the cash change and the stash state.
- **Perf.** Triangles and draw calls on Low at the mouth and in the stash room. `lightKeyChanges` stays 0 with two lit divers.
- **Screenshots.** In headless WebGL: the mouth from outside, the passage by torchlight, a pocket from below and above, the squeeze, and the stash room.

**Size.** Four PRs, about two to two and a half days of thread work:
1. Finite tank air: drain, refill, the gauge, the protocol bump and prediction tests (about half a day).
2. Shape, collision, the air-pocket and out-of-breath rules, and the tests.
3. The client view: the mesh, darkness, the dive light and beam, the guideline, and screenshots.
4. The stash and finds, the payout, the map, sea life and the e2e.

**Open questions for the owner**
1. Location: the north wall near x 180 (clear water, away from the other sites), or another spot you have in mind?
2. ~~Scuba air~~ decided: finite tank air everywhere (see above).
3. Reward: about $15k plus a weapon case, once per player every 20 minutes. Bigger, smaller, or first-come only (more competitive, more griefing)?
4. Name on the map: "Blackwater Caves" unless you prefer another.

### Boat rod fishing (spec, not built)

The owner's ask (2026-12-04): "drive out on boats and go fishing". Rod and reel fishing from any boat (or a pier), built on the species table (`shared/src/spearfish.ts`, `docs/FISH.md`) and the **fish market** spec above, so a rod catch goes into the same catch bag and sells at the same stall. **Spec only. Nothing here is built until the owner says go.** The fish market (its bag, prices and stall) is a hard dependency: build it first, or as phase R0 of this.

**Phases** (the owner's priorities first)
- **R1 Core loop:** a rod, cast, wait, bite, the tension fight, landing the fish into the bag. Fishing from any boat seat or a pier end.
- **R2 Where to fish:** fishing grounds by habitat (reef, wreck, shelf rim, offshore), bottom fishing against trolling, the boat fishfinder, bird flocks over feeding tuna, a fishing charter boat at the East Quay rental berths.
- **R3 Payoff:** record-sized fish only a rod finds, a trophy wall at the stall, a room leaderboard, and per-account bests.
- **R4 Tournaments:** a 10-minute room event, entry fee into a pot, heaviest single fish wins.
- **Later (not v1):** gear progression (R5), crew play and rod holders (R6), shark steals and dynamite fishing (R7). Phone controls are in R1, not later: every action needs a phone button from day one.

**R1. The core loop**
1. **Get a rod.** A rod is a holster item (the Tab selector, `#630`): bought at the fish market stall for $100 and kept for the session, or lent free with the fishing charter (R2). It is not a weapon; with it out, the fire button casts and reels.
2. **Cast.** Hold fire to charge (a power arc on the HUD), release to cast in the aim direction: 8 to 35 m from a boat or pier, further with better gear later. The lure splashes and sinks to the chosen depth: **bottom** (it sinks to the seabed, for reef and wreck fish) or **mid-water** (it stops at 8 m, for pelagics). The scroll wheel or a phone toggle picks which before the cast. You can't cast while driving a moving boat, swimming, or from the street (the lure must land in water deeper than 1.5 m).
3. **Wait for a bite.** The server rolls a bite chance once a second from the fishing ground under the lure (R2 sets the odds; R1 ships with one table for the whole sea). Typical waits: 5 to 25 s. A nibble first (the bobber dips, a tick sound, the rod tip twitches), then a strike: "Fish on!". Holding fire within 1.5 s of the strike sets the hook; miss it and the fish is gone.
4. **Fight.** Hold fire to reel, let go to give line. A tension bar sits by the crosshair, green to red:
   - Reeling while the fish swims away raises tension; reeling while it tires or turns brings line in.
   - **Snap:** tension at 100% for 0.4 s breaks the line (fish and lure lost).
   - **Throw:** tension under 10% for 2.5 s lets the hook fall out.
   - **Runs:** every few seconds the fish surges, telegraphed by a shake and a "RUN" cue, and line screams off. Ease off during a run, reel hard between them.
   - **Leaps:** marlin, tuna, barracuda and amberjack jump clear of the water on runs (client-only animation from the fight state). A marlin fight lasts about 90 s; a snapper about 10 s.
   - **Line out:** the spool holds 200 m; a fish that runs it out snaps the line. A boat driver can chase the fish to win line back (a real tactic, and a reason to fish with a friend).
   - **Steer:** moving the aim left or right of the fish's bearing turns it and tires it faster (a small stamina bonus, optional on phones).
5. **Land it.** When the line is under 3 m the fish is at the boat; it is gaffed automatically and goes into the catch bag (fish market rules: 60 kg or 8 fish). A marlin or bluefin is a **trophy haul** under the market spec. A full bag: the fish is released with "Bag full, sell your catch", after you still see its length and weight. Landing shows the same "Caught!" banner as spearfishing (species, cm, kg, value, trophy and record flags).

**The fight model** (`shared/src/fishing.ts`, pure and deterministic)
- Each hooked fish gets a seed from the room RNG. Its species and length come from the bite roll; from those come `stamina` (proportional to weight), `pull` (top swim speed against the line), `runEvery` and `runPower` per species (a table appended beside `FISH`, never reordered: wire indices).
- State per angler: `lineOut` (m), `tension` (0..1), `stamina`, `bearing` (where the fish is, relative to the rod tip), `runTicks`, and the snap and slack timers. One `fightStep(state, reel, aimYaw, boatVelocity, dt)` updates it. The server runs it every tick for each fighting angler.
- **Prediction:** the reel is the fire button, already in the input stream, so the angler's client runs the same `fightStep` on its own inputs and replays unacknowledged ones on each correction, as movement does. The tension bar never lags by a round trip. The server's result (landed, snapped, thrown) is authoritative; a mismatch is rare because the fight depends only on the seed and the inputs.
- **Bite roll:** `biteChance(ground, method, lureDepth, boatSpeed, tick)` and `rollFish(ground, method, rng)` return a species and length. Lengths reach the top of `sizeCm`, which school fish never do (they are 0.84 to 1.08 of `length`), so the record fish of every species come from the rod.
- **Rod fish are not school fish.** A hooked fish is a new, virtual fish drawn from the ground's table, not one of the `SCHOOLS` fish. Nothing changes in the spearfishing wire (still one byte per fish key, `FISH_TOTAL <= 255`), spearfishing stock is untouched, and a lure can hook a tuna where no school happens to be. A school near the lure raises the odds for its species (its pose is a pure function of the tick, so the server checks this cheaply), and the fish on the line is drawn with that species' model.

**R2. Where to fish**
- **Fishing grounds** (`shared/src/fishing-grounds.ts`): areas in world coordinates with a species table each, reusing the layout's constants so they follow the world: **the bay and patch reefs** (snapper, grouper, coral fish, spadefish; bottom), **the wreck** (grouper, amberjack, barracuda, the biggest groupers; bottom), **the shelf rim** (mackerel, trevally, amberjack, barracuda; trolling or mid-water), **offshore past the drop-off** (yellowfin, bluefin, marlin; trolling), and **piers** (snapper, coral fish, mackerel only, slow bites). The seabed depth under the lure (the existing seabed query) decides bottom fishing reach: a bottom rig can't reach past 60 m.
- **Trolling:** with the lure set to mid-water, a boat moving at 3 to 9 m/s drags it behind and the odds for pelagics triple; faster than 12 m/s and nothing bites. The angler is a passenger, or the driver with the boat at trolling speed (driving and trolling at once is allowed, but a strike must be fought from a stopped helm or by a passenger).
- **Fishfinder:** a HUD panel while aboard any boat with a rod out: a scrolling sonar strip with the seabed profile under the hull, marks for school fish within 40 m (real `SCHOOLS` poses) and a depth readout. It is a canvas on the HUD, no 3D. The full map shows the grounds as soft tinted areas with names ("Wreck grounds", "Blue water") once you own a rod.
- **Bird flocks:** every few minutes one offshore ground gets a **feeding frenzy**: a gull flock (the existing `birds.ts` flocks, a second offshore flock with its own perches on the water) wheels and dives over a patch about 40 m across for 90 s, with white-water splashes. Bites there are five times as likely and favour yellowfin and bluefin. Visible from about 400 m. The frenzy's place and time are a pure function of the tick and the room seed, so nothing is streamed.
- **Fishing charter:** one speedboat (the ZEFIRO model we already have) added to `RENTAL_BERTHS` beside the jet skis, hired like them ($100 plus a $200 deposit), with two rods lent while hired. Rod holders on the transom are drawn in code. No new boat model in v1 (see the open questions).

**R3. Payoff**
- **Sale:** everything goes through the fish market spec unchanged: same bag, same `fishPrice`, same stall, the same "Keep trophies" button.
- **Records:** a fish within 3% of its species' top `sizeCm` is a **record** (its own banner and a fanfare). Rod-only, so fishing has a prize spearfishing can't reach.
- **Trophy wall:** at the stall, a board showing the room's heaviest fish of each species today (name, kg, the angler's display name), redrawn as a canvas texture when it changes. The heaviest fish ever landed in the room also hangs on the stall's hook rack as a model (the species GLB, already loaded nearby).
- **Leaderboard:** a "Fishing" tab on the existing scoreboard: heaviest fish, total kg and dollars sold this session per player. Per-account bests (heaviest per species) go through the progress interface (Online-ready rule 5), saved async outside the tick; guests keep session bests only. A cross-room, all-time board waits for accounts to be configured (O2).

**R4. Tournaments**
- Any player at the stall can call one (cooldown 20 minutes per room), or the room starts one every 30 minutes while at least 2 players own rods. A 2-minute warning banner for everyone, then a **10-minute** window.
- Entry is $100 at the stall during the warning; the house adds $500. The heaviest single fish **landed** during the window (weighed by the server on landing, not on sale) wins the pot; second gets the entry fees back. A live top-3 strip on the HUD for entrants. Ties go to whoever landed first.
- On in free-roam rooms; off in zombie rooms (fishing itself stays on there).

**Later phases (R5 to R7)**
- **R5 Gear:** rods (spinning $100: 35 m cast, 30 kg drag; deep-sea $1,500: 50 m, 80 kg, 400 m spool; fighting chair on the charter, stamina drains faster). Lures pick the species: a jig for reef, a skirted trolling lure for marlin, live bait for anything at slower bites. Saved per account through the same unlocks interface.
- **R6 Crew:** rod holders on the charter: up to two trolling rods set while driving; on a strike, the rod bends and anyone aboard presses the interact button to take it. A big fish **tows the boat**: a pull on the hull toward the fish, computed in shared from the fight state so the driver's prediction includes it (this is why it waits: it touches boat prediction and needs the full suite).
- **R7 Chaos:** **shark steals**: hooked fish fought inside a shark area (the marine unit's sharks, `server/src/marine.ts`) can be hit by a shark mid-fight, leaving a head worth 20%, and a shark can take the whole fish if you reel too slowly. **Dynamite fishing:** a grenade, C4 or mine set off in water kills fish in a 12 m radius: virtual fish float up as pickups (touch to bag, any swimmer or boat), school fish in range are marked speared. Seen by a police boat, it is a crime (1 star; police are per-player opt-in as today).

**Controls**
| Action | Keyboard and mouse | Phone |
|---|---|---|
| Rod out | Tab holster (rod slot) | Holster wheel |
| Bottom or mid-water | Scroll wheel while not cast | DEPTH chip beside the fire button |
| Cast | Hold fire to charge, release | Hold CAST (the fire button relabels), release |
| Set the hook | Hold fire on the strike | Hold REEL |
| Reel / give line | Hold fire / release | Hold REEL / release; the button's ring shows tension and pulses red near a snap |
| Steer the fish | Aim left or right | Look drag (optional) |
| Reel in an unhooked lure | Hold fire | Hold REEL |
| Cancel cast | Holster or a holster key | Holster wheel |
| Take a rod from a holder (R6) | Interact | the interact button |

All prompts go through `input-hints.ts` ("Hold fire to reel" prints the touch label on a phone). Haptics on Android via `navigator.vibrate` on strikes and near-snaps; iPhone Chrome has no vibration API, so the ring and a sound carry it there.

**Server and network design** (Online-ready rules apply)
- `server/src/fishing.ts`, a room-owned `Fishing` like `Spearfish`: per-angler cast state, the fight step, bite rolls once a second, grounds, frenzy schedule, tournament; disposed through the room. It hands landed fish to `FishMarket.store(id, catch)` and pays nothing directly.
- **Messages** (appended at the next free type, one round-trip test, one protocol bump, taken last on a fresh rebase because sibling specs bump too): `FishingAction` client to server (cast with power and depth mode, cancel); `FishingState` server to the angler on change (lure landed point, hooked with the fight seed, species and length, landed or lost with the reason); `FishingEvent` to the room on change (a landing worth a banner, records, frenzy start, tournament state and its top 3 with names, never in the snapshot). The client never sends a fish, a length or a price.
- **Snapshot:** per player, only while fishing, a 2-bit state (idle, cast, hooked, landing) plus the lure's offset from the player (two bytes, quantized), so others see the line and the splashing fish at 15 Hz. No strings, nothing for non-anglers.
- **Server checks:** a living player with a rod out, in water reach (boat seat, pier end, or standing in shallows), the lure point in water; casts rate-limited; the fight runs only on the server's copy.
- **Tick cost:** a fighting angler costs one `fightStep` (a few dozen flops); a waiting angler costs one bite roll a second, folded into the once-a-second step. Measure with `pnpm perf:server` with 10 bots fishing; it should not move the mean tick.
- **Death and leaving:** dying, leaving or entering a vehicle's helm mid-fight loses the fish; the bag follows the fish market's rules.

**Assets** (budget-aware)
- **Rod and reel:** one free model (CC0 first, else CC BY), about 3k triangles, one material, about 0.15 MB built, loaded on first rod equip so it costs nothing at spawn. Recorded in `CREDITS.md`.
- **Line:** one thin line or ribbon per angler with a sag, drawn from the rod tip to the lure (one draw each, client-only). **Lure and bobber:** tiny merged meshes in code.
- **Fish on the line:** the existing species GLBs; the jumping fish is a single instance per fight.
- **Birds:** the existing gull model and flock system. **Splashes:** the existing water spray particles. **Charter rod holders:** code-built cylinders on the speedboat.
- **Sound (CC0):** cast whoosh, reel click, drag scream, line snap, splash, gaff. Each credited.
- No new boat model in v1, no lights (the point-light pool and `lightKeyChanges` stay unchanged).

**Performance.** Nothing new at the Low spawn view, so the 800k triangle and 270 draw-call marks don't move; the rod loads lazily, the line and lure are 2 draws per visible angler, the frenzy is the existing flock. The fishfinder is a HUD canvas updated at 10 Hz only while shown. The first download doesn't grow (rod, sounds and the charter's rod holders load on first use). Server: as above, measured.

**Tests**
- Shared: `fightStep` (snap, slack throw, runs, line out, landing distance; same seed and inputs give the same outcome on server and client), `biteChance` and `rollFish` per ground (no reef fish offshore, trolling speed window), record lengths, the frenzy schedule is a pure function of tick and seed, codec round trips.
- Server: cast checks (no cast on land, while driving, under water), bite roll timing, the fight landing into the bag, a full bag releasing the fish, losing the fish on death, tournament entry, scoring and payout once, a double claim doing nothing.
- E2E: two real clients on the charter, one driving and one trolling; a scripted strike, the angler fights and lands it, the other sees the line, the jump and the banner. Screenshots: casting from the boat, the tension bar mid-run, a marlin leap, the fishfinder, a frenzy from 200 m, the trophy wall, the phone controls (CAST and REEL), the tournament strip.

**Open questions for the owner** (recommended answer first; these are built if unanswered)
1. **Build order:** build the fish market first, then fishing on top? Recommended yes: fishing pays nothing without it.
2. **Rod:** buy at the stall for $100 (kept for the session), or free for everyone? Recommended $100, plus free loan rods with the charter.
3. **Fishing boat:** reuse the speedboat as the charter, or source a real centre-console sportfisher model? Recommended: reuse now, and look for a free CC sportfisher model later (cost: one boat model at about 1 MB, loaded on sight).
4. **Fight feel:** one button (hold to reel) with tension, as specced, or a richer reel plus drag-setting control? Recommended one button; it works the same on a phone.
5. **Fishing from piers and the shore:** allowed (reef fish only, slow) or boats only? Recommended allowed: it teaches the game before the boat trip.
6. **Overfishing:** soft depletion (a ground's odds drop 10% per fish landed there in 5 minutes, recovering over 10) to stop one spot being camped? Recommended yes.
7. **Tournaments:** $100 entry plus a $500 house pot, every 30 minutes, 10 minutes long? Numbers are one table.
8. **Dynamite fishing (R7):** a police crime and kills school fish too? Recommended yes to both.

**Rough size.** R1 core loop with the fight model, prediction, codec and protocol bump, rod model and phone controls: about three days (medium-high risk: it adds a predicted mini-sim). R2 grounds, trolling, fishfinder, frenzy and charter: about two days. R3 records, trophy wall, leaderboard and account bests: about a day and a half. R4 tournaments: about a day. R5 to R7: about a day each, with R6's boat towing the riskiest (boat prediction; label `full-ci`). On top of the fish market's two to three days.

### Armored truck heists (built, PR open, not merged)

**Changed after the owner's first playtest (2026-12-04):** the truck is now its own model, a conventional-cab cash van ("MD '84 Armored", CC BY) repainted silver with the fictional Bayvault livery, on its own 6 m collision box (`ARMORED_TRUCK_SHAPE`, which bullets, C4 and tyre hits also use); its rear doors are drawn by `client/armored-truck-view.ts` so they swing open. A blast at the rear doors only opens them: the truck takes none of that blast (`ArmoredTruck.shields`), where before a C4 charge on the doors could wreck and blow up the whole truck. There is no drop-off any more: each grabbed bag pays $500 at once, and a player can grab the next straight away. The carry, drop-off and loose-bag rules below are superseded for the truck (`server/src/carry.ts` is unused for now). The driver and guards are officers to every rule but wear the firm's uniform: their snapshot `look` runs from `GUARD_LOOK` (160, shared `isGuardLook`/`officerBody`), drawn with `GUARD_CAST` (civilian-34 and civilian-35, the Rocketbox security scans repainted grey with navy Bayvault patches, chest tab and back print), one of each per truck, and at their post they face the street.

The owner's pick (2026-12-04, from the coordinator's "cheap wins" list): a cash truck drives a route through the city, players stop it, blow the back doors and run with the bags while the police come. **Spec only. Nothing here is built until the owner says go.**

**Today.** Everything the job needs already exists in pieces: traffic drives `routableLanes()` with per-driver pace (`server/src/traffic.ts`), shot-out tyres slow and pull a car (`shared/tyres.ts`, `flats`), cars have health and wreck (`VEHICLE_HEALTH`), C4 is thrown and sticks to cars (`shared/charges.ts`), heat and stars drive the police and the pursuit (`shared/heat.ts`, `server/pursuit.ts`, roadblocks at 4+ stars), and the bank heist carries loot in a bag that spills on death and pays at a drop-off (`server/src/bank.ts` `bags`, `stepCarriers`, `DROP_OFFS`; `client/heist-bags.ts` draws the bag on a carrier's back).

**Gameplay loop**
1. **Announce.** Every 8 to 12 minutes (random within the window, seeded per room) a truck leaves the Harbor Key bank's loading bay. A banner says "Cash truck leaving Biscayne Mutual" to everyone in the room, and the map and minimap show it as a moving marker with its next stops. It visits three stops (a casino cash run, a shop row, the Lantern Point marina office) and returns to the bank, about four minutes at traffic pace. If nobody touches it, it finishes and the next one is scheduled.
2. **Stop it.** The truck is a heavy car with two crew in the cab. It has three times a car's health and run-flat tyres: each tyre takes four hits before it goes flat (not one), and with two flats it pulls over and stops. Ramming it with enough speed (the existing crash damage) or blowing the cab also stops it. It never stops on its own for a player standing in the road; it brakes, then pushes through at walking pace, like a cruiser.
3. **The crew.** When the truck stops under attack, the two guards climb out and fight (the police officer AI, with the guard look, sidearm and shotgun). The first shot or ram on the truck adds 3 heat (2 stars at once), so a cruiser is already on its way.
4. **Blow the doors.** The rear doors only open to explosives: C4 stuck on the doors (one charge), a grenade or RPG hit within a metre of them, or a second charge anywhere on the body. Guns and melee do nothing to them. The blast throws the doors off (client debris, the existing car-door break) and adds 7 more heat (10 in all, 4 stars), which brings roadblocks.
5. **Grab the bags.** The cargo holds six cash bags of $500 each (a $3,000 truck, about half a bank vault). Standing at the open back and holding Use grabs one bag in 1.5 s. A player carries **one bag at a time** and must run or drive it to a drop-off before going back for another, so a crew of two or three empties it far faster than one player, and solo players have to choose between greed and escape. Bags left in the truck stay for two minutes, then the truck is towed away (despawns out of view).
6. **Carry and escape.** A carrier walks normally but cannot sprint, climb ladders or use the jetpack, wingsuit or jet wing; they can drive, ride and swim. Dying drops the bag where they fell (the bank's loose-cash path); anyone can pick it up, including other players, so a rival crew can let you do the work and then ambush you. A bag pays out at any existing heist drop-off (Bayfront Motor Works, Lantern Yacht Club Service), on foot or in a vehicle. Leaving the room drops the bag where you stood.
7. **Rewards.** Cash through the wallet hook ("Armored truck"), the payout banner, and nothing else in v1.

**Controls**
- Shooting, ramming and explosives use the controls players already have. Nothing new to learn until the doors are open.
- **Grab:** at the open back a prompt says "Hold E to grab a cash bag ($500)" through `input-hints.ts` (`holdHint`); a phone shows the action button labelled GRAB, held the same way. While carrying: "Carrying $500 · Get to a drop-off" with the nearest drop-off's distance, and a waypoint to it set automatically.
- **Drop:** no drop key in v1 (decision below). A bag leaves your hands only by paying out, dying or leaving.
- **Map:** the truck's marker (an orange van icon) and its route line show on the minimap and the full map while it runs. Drop-offs show as $ markers only while you carry a bag, so the map stays quiet otherwise.
- Phones need one new button state (GRAB), which reuses the existing action slot. No new keyboard key.

**Server and network design** (Online-ready rules apply)
- **Carrying is its own module, not part of the truck,** so the planned smuggling run and the fish market's haul can share it: `server/src/carry.ts`, a room-owned `Carry` holding `{ kind, value }` per player, with `pickUp`, `drop(at)`, loose items on the ground, the movement limits (a `heavy` flag the shared sim reads, like stance), payout at a drop-off list passed in, and the drop on death and disconnect. The bank's `bags` move onto it in the same PR so there is one carrying path, and `client/heist-bags.ts` becomes the view for any carried item.
- `server/src/armored-truck.ts`, a room-owned `ArmoredTruck`: the schedule, the route (the existing Dijkstra over routable lanes from `pursuit.ts`, between fixed stops), the truck's state (`driving`, `stopped`, `breached`, `towing`), its door health, the bag count and the crew. The truck is a real `VehicleState` driven by the traffic code with a fixed route instead of `pickTurn`, so it brakes for lights, yields to sirens and collides like any car. The crew are spawned through `Police.deploy` with a guard flag so they fight like officers but aren't counted as police kills (killing a guard is `defeat`, 2 heat).
- `shared/armored-truck.ts`: the stops, `TRUCK_HEALTH`, `TRUCK_TYRE_HITS`, `BAG_VALUE`, `BAGS`, the grab zone behind the doors (`truckBackZone(vehicle)`), `canGrab(...)`, and the door rule (which hits breach). New heat entries in `HEAT_POINTS`: `truckHit: 3` (first shot or ram), `truckBreach: 7`.
- **Wire:** the truck rides in the snapshot as a vehicle like any other, with a new vehicle kind (its model and run-flat tyre state) and one flag bit for "doors open". Everything else is an event: `TruckState` (server to everyone, only on change: phase, route stops, bags left) and the carry state (who carries what, in the existing bank-state pattern, generalised). The grab is the existing Use input; the server checks the zone, a living player on foot, the doors open, bags left and the player not already carrying. One protocol bump, one or two new message types, taken last on a fresh rebase because sibling threads bump too.
- **Tick cost:** one extra car and two guards while a truck runs, which traffic and the police already pay per car and per officer (about 4 µs a car per tick). The schedule check folds into the once-per-second step. No database or network calls in the tick.
- **Rooms:** free roam only in v1. Zombie rooms skip it (no police there). It respects the per-player police toggle: a player with police off still triggers the guards and the heat, but no cruisers come for them, as with the bank today.

**Assets**
- **The truck model is the one real gap.** We have the traffic pickup, the Humvee and 1980s sedans, nothing like a cash van. Plan: find a CC0 or CC BY armored cash truck on Sketchfab or Poly Haven (realistic, not low-poly; record it in `CREDITS.md`), with separable rear doors, under about 20k triangles at LOD0 so the pipeline's LODs fit Low. My confidence that a good free one exists is moderate, not certain. Fallback: a box body built in code from the kit's metal panels on the traffic pickup's chassis and cab. It would read as a utility truck rather than a proper armored van, which is the honest ceiling if no model turns up.
- Doors flying off reuse the car debris path. Cash bags reuse `heist-bags.ts` (canvas-wrapped, no new model). The guards reuse the police officer bodies with a grey uniform dye (`outfit-dye.ts`).
- Sound: a heavier engine (the pickup's, pitched down), the existing explosion, a door clang. No new licences expected beyond the truck.

**Performance.** One extra vehicle and two people while a truck is out, inside the traffic budget (it replaces a traffic car while it runs, so the snapshot's vehicle count doesn't grow). No lights added: the truck has no beacon light, only an emissive amber bar, so the fixed point-light pool and `lightKeyChanges` stay at 0. The truck must stay within 8 vertex buffers per mesh (the WebGPU trap). It is a moving car, so it is culled by the per-tier car range like traffic and never sits in the Low spawn view for long; no budget is raised. The map marker is DOM and canvas only.

**Tests**
- Shared: the door rule (C4 on the doors breaches, guns don't), run-flat tyre counts, grab zone, codec round trips.
- Server: the schedule fires in its window and is seeded per room, the truck follows its stops and returns, two flats stop it, guards deploy when it stops under attack, a breach sets heat, a grab moves $500 into one player's carry, a second grab while carrying is refused, a bag drops on death and can be picked up by someone else, payout at a drop-off pays once, the bank heist still works on the shared `Carry` (its tests unchanged), everything disposes with the room.
- E2E (real clients): one player stops a scripted truck and breaches it, grabs a bag and drives it to a drop-off; the second client sees the truck, the open doors and the bag on the first player's back. Screenshots: the truck in traffic by day, the map marker, the breach, a player carrying a bag, the phone GRAB prompt.

**Open questions for the owner** (recommended answer first)
1. **How often?** Every 8 to 12 minutes per room (recommended), so a session usually sees one or two. Or only on demand from a phone call or job board.
2. **How much?** $3,000 a truck in six $500 bags (recommended, about half the bank vault with much less setup). More would make it the best money in the game.
3. **One bag at a time?** Yes (recommended): it makes it a team job and creates the race back to the truck. The alternative is the bank's bag capacity ($2,000), where one player cleans out most of it.
4. **Doors: explosives only?** Yes (recommended), so the heist teaches C4 and grenades. Or allow a slow drill like the bank's.
5. **Can other players steal your bag?** Yes, by killing you (recommended, it is the multiplayer drama). Or bags vanish on death.
6. **A drop key?** Not in v1 (recommended). Throwing a bag to a teammate in a getaway car is a good v2.
7. **Truck model:** if no good free armored van turns up, accept the kit-built box truck on the pickup chassis, or pay for a model (we'd record the licence)?

**Rough size.** About three to four days for one thread: the shared `Carry` module and moving the bank onto it, with the bank's tests passing unchanged (one day); the truck's route, schedule, door rule, guards and heat (one day); the client truck model or kit body, doors debris, map marker, prompts and phone button (one day); e2e, screenshots and fixes (half to one day). Medium risk: the truck model may not exist for free, and the protocol bump and the bank refactor will touch code sibling threads also change, so it lands on a fresh rebase.

**Status (`armored-truck-heist`, built; the owner tests it before merge).** Built with the recommended answers above. Where it differs from the plan:
- **Code:** `shared/armored-truck.ts` (stops, numbers, doors, grab spot, prompt), `shared/net/truck-codec.ts` (TruckState 57, TruckAction 58, protocol 120), `server/src/armored-truck.ts` (the run), `server/src/carry.ts` (carrying, reusable), `client/src/armored-truck-view.ts` (the box), `client/src/truck-ui.ts` (prompt, chip, phone button). The truck's ids are 0xec00 to 0xec0f; it drives and is cut as the pickup class (`ARMORED_TRUCK_CLASS`), so its physics, cab glass and seat are the pickup's.
- **Route:** Biscayne Mutual, Pelican Fuel, Lantern Park, the Bayfront casino and home, driven by the traffic code toward each stop's lane (`Traffic.spawnOwned`, `costTo`). A lap takes about five minutes. With someone near the bank when it gets home, it goes round again rather than vanish in front of them.
- **The look:** no free armored van model was used. The cab is the traffic pickup in gunmetal (its own fleet on every tier, `ARMORED_STYLE`), and the armoured cargo box, rear doors, hold and bags are built in code over its bed. The amber roof bar is emissive only (no light).
- **Guards:** the two crew are police officers with a `guard` post (`Police.deployGuard`): they fight whoever attacked the truck within 35 m, whatever that player's police setting, aren't part of any dispatch, and walk back to the truck. They look like police for now. Killing one counts as killing an officer (3 heat), not 2.
- **Grab:** one press of E (or the GRAB button on a phone) starts a 1.5 s grab that you lose by walking off, like the bank's bagging, not a held key.
- **Not yet:** (the bank heist pays on the grab too since #746, so nothing carries bags now); a carrier isn't slowed and can still sprint or use the jetpack (that needs a predicted flag in the sim); the doors swing open rather than fly off as debris.
- **Testing:** `TRUCK_FIRST=seconds` brings the first truck sooner; `TRUCK_OPEN=1` makes each truck stop with its doors open as it leaves (the e2e grab test, `e2e/armored-truck.spec.ts`).

### Skydiving, base jumps and ring courses (built, for owner testing)

**Status (`skydive-ring-courses`, built, PR open, not merged).** Three courses and no new keys. Where the build differs from the spec below, the physics decided it: the wingsuit from a standing exit barely glides (from the 96 m casino roof, a run-off of 6 m/s lands about 40 m out; it needs a moving exit, 25 m/s or more, to fly), so the two rooftop jumps are falls through horizontal hoops with the suit and canopy to steer, and the long wingsuit course is flown from a moving aircraft.
- **Courses** (`shared/skydive/rules.ts`, a table checked against the city's buildings in `rules.test.ts`): *Palma Plunge* (Palma de Sal roof, 96 m, three hoops east, pad on the quay) and *Avenue Drop* (five 14 m rings down the long avenue from 230 m over Lantern Bridge, from a helicopter at 30 m/s or more, pad at the mainland's first crossing). Start markers are on the map (the dive icon).
- **Run:** crossing the first gate the right way while falling or flying starts the clock (no start prompt, so there is nothing to add on a phone). Gates in order, a missed gate is +2 s and no gold, landing before the last gate, dying, straying 150 m off the line or 60 s past the last gate ends it; touching down in the pad finishes (bullseye -1 s, pad -0.5 s).
- **Gate code:** `shared/gate.ts` (`Gate`, swept `crossedGate`, from the races PR) and `shared/skydive/crossing.ts` on top of it (`crossGate` tells pass, miss and wrong way apart; `isCoreHit`).
- **Server:** `server/src/skydive.ts`, room-owned, one swept test per running player per tick. Medal tiers pay $500 / $1,500 / $4,000 once, repeats $100 once per 5 minutes per course, through `Wallet`. Best times are per room session for now (account stats are the follow-up).
- **Wire:** one message, `SkydiveState` (type 54, protocol 120), the course board and your own run.
- **Client:** `skydive-view.ts` (every ring of every course is one draw call, no lights; only the next ring bright, the one after dim, the pad after the last gate, a course's first ring when you're within 250 m), `skydive-ui.ts` (clock and ring count, result and medal, why a run ended; no key names).
- **Not built yet:** the drop shuttle (the Avenue Drop needs a player-flown helicopter for now), the two further drop courses, account-saved times, a jet run.

The owner's ask from 2026-12-04, idea 8 of the "cheap wins" list: a helicopter drop with rings to fly through, using the wingsuit, jetpack and parachute we already have. Specced first; nothing here is built until the owner says go.

**Why it's cheap.** The flight is done: `wingsuit.ts` (glide, stall, bank, crash damage), `chute.ts` (canopy, flare, no landing damage), `jetpack.ts` (12 s of fuel, 80 m ceiling) and `fall.ts` all run in the shared sim and are predicted by the client. A course adds no new movement. It adds rings, a run timer, a start, a finish and a reward.

#### The loop

1. **Start.** Walk to a course marker (a pad with a floating ring on the minimap and map, a `mapPois` entry), or ride the **drop shuttle** to altitude. Pressing the prompt arms the run: "Fly the first ring to start the clock."
2. **Fly.** Each ring is a gate in order. The next ring is bright, the one after it dim, the rest hidden. A direction arrow at the screen edge points at the next one. The clock starts when you cross ring 1, so the climb and the jump are free.
3. **Land.** After the last ring, a landing pad (a painted target, 20 m wide, bullseye 4 m) is the finish. **Touching down inside the pad ends the run**, which means the parachute is part of the course: a wingsuit landing is fatal (`groundImpact`, `WING_CRASH_PER_MS`), so you pull the canopy and steer in. Missing the pad doesn't fail the run; you can walk or glide to it, but the clock keeps running (60 s limit after the last ring).
4. **Result.** Time, rings in the centre, landing distance and a medal (bronze, silver, gold, set per course), then the cash. Retry is one prompt press, which puts you back at the start.
5. **Fail.** Dying, a wall crash, drowning or leaving the course corridor (see below) ends the run with no reward. No penalty beyond the fall itself.

#### Start points

| Kind | Where | Start | Notes |
|---|---|---|---|
| Base jump | Casino tower roof (96 m), Hotel Maravela roof, Harbor Key bank roof | Step off the marker | Short (20 to 40 s), low, tight: rings between towers and over streets. The chute has to open early, so landing is the test. |
| Drop | Helicopter shuttle over the bay | Jump from the cabin | The long, scenic courses: 400 m up, 60 to 90 s of glide, pad on the beach, a barge or Lantern Point. |
| Jet run (phase 2) | A pad on the mainland | Take off with the jetpack | Low rings over the bay and rooftops, 12 s of fuel, so about 8 to 10 rings and a refuel gate. Parachute when it runs dry. |

Launch set: **4 courses** (two base jumps, two drops), tuned in the real game with screenshots. The jet wing is owner-only today and stays out of v1.

**Drop shuttle.** A scripted Black Hawk on the existing helicopter autopilot (`heli.ts`, the one the police helicopter uses), with a new `DROP_ALT` (recommended 400 m; `HELI_CRUISE_ALT` is 34 m). It sits on a helipad (one at the East Quay, one at the military base), loads up to 4 players with the cabin seats that already exist, climbs, flies the course's start line and holds. Anyone presses the jump prompt to leave; the heli goes home when the cabin is empty or after 25 s. Player-flown helicopters work too: **a run arms anywhere** because ring 1 is the start, so a friend who flies you up in the Apache or Black Hawk needs nothing special.

#### Scoring and rewards

- **Time** is the score (ticks from ring 1 to touchdown, shown to 0.01 s). Medals are time cut-offs per course.
- **Ring quality.** Each ring has a rim (the ring) and a core (the inner third of the radius). A core hit gives a flash, a sound and counts toward "perfect run". Missing a ring (passing it on the wrong side or flying around it) adds **+2 s** and voids gold, but you can carry on. The run only fails from the list above, so a miss never forces a restart.
- **Landing:** bullseye (inside 4 m) takes 1 s off; inside the pad takes 0.5 s off.
- **Cash** (all tunable in one table): first bronze $500, silver $1,500, gold $4,000 per course, paid once per medal tier. Repeats pay $100 flat at most once every 5 minutes per course, so the ring courses aren't a money loop (the economy starts at $0 and the heist loops pay far more per minute). Races pay a purse by finishing order; see the shared-code section.
- **Leaderboard:** best time per course per account (the "longest jump" list from idea 10 can read the same stat). Shown in the course's map popup and on a board beside each marker: top 5 names, times, "you". Account-less guests rank for the session only.
- **Wallet.** Payouts go through `Wallet`, the medals and best times through the per-account stats interface (CLAUDE.md online-ready rule 5). Nothing here mutates cash directly.

#### Controls

No new keys: the course rides on the controls players already know.
- **Desktop:** the air prompt as now. Shift spreads the wingsuit, W dives, S flares and pulls up, A and D bank, Space opens the chute. Jetpack courses use V and Space as now. The start prompt is E on the marker or in the shuttle's cabin ("Press E to jump" through `input-hints.ts`, never a raw key).
- **Phone:** the same buttons that exist for the air: SPRINT spreads the wingsuit, JUMP opens the chute (`chute-prompt.ts`), the left floating stick steers. Two additions: the **start/jump prompt** gets a context button (the ENTER button's label changes, as it does elsewhere) and **RETRY** appears on the result card.
- **Phone-sized rings.** Touch steering is coarser than a mouse. We can't branch on device (CLAUDE.md), so ring radii are sized once for the worse input: 14 m radius on drop courses, 9 m on tight base-jump gaps, never under 7 m. A "ring size" setting (Normal / Large) is an open question.
- **HUD:** one timer, ring counter and distance-to-next, in DOM like the holster UI (no draw calls). The arrow is a DOM element rotated from the camera yaw.

#### Server design

All of it lives in a `SkydiveSystem` owned by the `Room` and disposed through it (rules 1 and 2); mode and course set come in the `Room` options, not env (rule 3).
- **Course data** is pure and static in `shared/world/skydive.ts` (a table like the races' `shared/world/races.ts`): id, kind, start marker, ordered gates (position, facing, radius), landing pad, medal times, cash table. Seeded by nothing; deterministic. Gates are authored by hand, then checked by a unit test (each ring at least 12 m clear of buildings, gate spacing within wingsuit reach from the previous one by the glide model, pad on flat ground, no ring under water).
- **Run state** per active player (`CourseRun`): course id, next gate, start tick, misses, core hits. At most one run per player. State is per session; only the best times and medals are saved, asynchronously and batched outside the tick (rule 7).
- **Gate test**, each tick, only against the player's *next* gate: does the segment from last tick's position to this tick's cross the gate's disc, in the facing direction? A 60 m/s dive moves 2 m a tick, so a point-in-ring test would tunnel; the segment test does not. Cost is one ray-disc test per runner per tick, which is not measurable, and zero for players without a run.
- **Authority:** the server decides gate hits, time and rewards from its own sim; the client only draws and predicts movement as now. A client can't claim a time. The 60 s post-ring limit and a corridor check (more than 150 m from the line between the previous and next gates ends the run) stop a run being left open forever.
- **Wire:** gates are not sent, since both sides know the course by id. The snapshot is unchanged. New event messages (no strings, rule 6): `RunStart(course)`, `GateHit(index, core)`, `GateMiss(index)`, `RunEnd(result, ticks, medal)`, plus a roster-style leaderboard message when the board is opened. Network message types take the next free ids after 32 (BuildingFire 30, OwnerUnlock 31, Topple 32); the races spec adds `RaceState`, `RaceAction` and `StuntEvent` the same way, so ids and the protocol bump are taken last on a fresh rebase. Protocol bump with a round-trip test.
- **Others see:** other players' wingsuits already render from the snapshot. Rings are drawn only for the runner's own run. In a group drop everyone gets their own run on the same course; the result card lists the others' times so it plays as a race with no extra server code.

#### Overlap with checkpoint races (shared ring code)

The checkpoint-races spec (next section) already plans this machinery, so it is shared, not copied. Recommendation: build it first as its own small PR (the swept `crossedGate` test and the gate shape from the races spec, in `shared/race.ts` or a small `shared/gate.ts` split out of it, whichever feature gets the go first) and have both features use it.
- **Shared:** the `Gate` shape and segment-disc crossing test, `CourseRun` (next gate, start tick, finish, times), medal and best-time bookkeeping, the event messages for run start, gate hit and run end, the leaderboard key (`courseId`), the client `gates-view.ts` (instanced ring meshes, next/after-next tinting, arrow, timer, minimap marker) and the ring sounds.
- **Skydive only:** the air flight rules, the landing pad finish, the core/rim scoring and misses, the shuttle and the base-jump markers.
- **Races only:** vehicles (cars, jet skis, jets), laps, many players ranked against each other live, grid starts.
- A race gate is the same gate with a bigger radius and a vertical limit; a skydive ring is a gate with the full 3D facing. So `Gate` carries a `radius` and a `facing` vector, nothing skydive-specific.

#### Performance

- **Rings:** one `InstancedMesh` per course with at most three rings visible (next, after next, a faint far one), about 100 triangles each, one draw call, no lights (the point-light pool re-keys every shader if it changes, `lightKeyChanges` must stay 0), glow by emissive and a billboard halo. Created when a run arms and disposed through the world session when it ends or you leave the room.
- **Markers:** the start pads and boards sit away from the Low perf spawn positions; each is under 2 draw calls and loads on approach (nothing in the first download, Medium's 15 MB gate is untouched).
- **Streaming is the real risk.** A wingsuit crosses cells at 42 to 60 m/s, faster than any ground play, and drop courses fly over the whole bay. Cell loads and the sea LOD must keep up from 400 m without hitches. Before building the long drops, measure current wingsuit streaming in a real browser with `?stats` (existing wingsuit flights are the baseline). The Low triangle cap (800k) applies to the view from 400 m down; if it blows, long courses get a shorter drop height on Low, not a higher budget.
- **Server:** no new per-tick cost beyond the runners' gate test. The shuttle is one scripted aircraft per room, off when empty.
- **Tests:** unit tests for the segment crossing (including a 60 m/s dive that would tunnel a point test), run lifecycle, medals, course validity (the checks above); an e2e with two real clients on a base-jump course; screenshots of rings, HUD and the landing pad in the real game (the quality rule).

#### Rough size

About 8 to 10 days of thread work in 4 PRs, less if the gate module is already in from the races:
1. **Shared course module** (gates, crossing test, run tracker, events, protocol, tests): 1.5 days. Shared with races.
2. **Skydive system and courses** (server system, the 4 courses, medals, leaderboard, wallet): 2 days.
3. **Client** (rings, HUD, arrow, markers, pad, phone prompt, sounds, minimap): 3 days.
4. **Drop shuttle and tuning** (scripted Black Hawk, helipads, flying every course with screenshots, streaming check): 2.5 days.
Phase 2, not counted: jet run courses (fuel gates), ghost replay of your best run, group "last one down" mode.

#### Open questions (recommendations first)

1. **Drop height.** 400 m (about 45 s of free fall, and a glide of well over a kilometre). Check the sky, fog and sea at that height first; if the world has a height cap, stay under it.
2. **Is landing on the pad part of the run?** Yes: it makes the parachute matter and it's the satisfying end. The 60 s grace stops a hard-to-reach pad from voiding a good run.
3. **Does a missed ring fail the run?** No, +2 s and no gold. Failing on a miss feels bad on a phone.
4. **Can you open the chute mid-course?** Yes, it's slow and will lose the medal on time alone, so no rule is needed.
5. **Payouts.** $500 / $1,500 / $4,000 first clears, $100 repeats on a 5 minute timer. Tunable in one table; the owner's call on what feels right against the other money loops.
6. **Ring size setting (Normal / Large).** Skip for v1; ship one phone-friendly size and add the setting if playtests show it's needed.
7. **Do police react to a wingsuit pilot over a crime scene?** No: heat 0 on these courses, no change to police.
8. **Player-made courses.** No. Hand-authored only; user-submitted course data would be untrusted input (rule 9) and is a feature-request-sized project.
9. **Who builds the shared module first, races or skydive?** Whichever gets the go first; the module is the same either way, and the races spec recommends stunts, then races, so the gate code will likely land with races.
10. **Jet run in v1?** No, phase 2. Jet fuel (12 s) makes the course design its own problem and the base jumps and drops already show off the wingsuit.

### Stunt jumps and checkpoint races (spec, not built)

The owner's pick (2026-12-04): ramps placed around the city that pay cash for a clean jump, and checkpoint races for cars, jet skis and aircraft that friends can join. **Spec only. Nothing here is built until the owner says go.** Skydiving rings are a separate thread and will reuse the gate code described below.

**Today.** Drawbridge leaves already launch cars (`shared/vehicle.ts` `launch()`, tumble flight, wheel-spring landings, about 27 m past the tip at 80 km/h and 66 m flat out), and `client/src/car-landing.ts` reads the sim's vertical speed for touchdown. Aircraft, boats and the jet wing exist. There is no shared "gate" or race concept, no timing, and no stunt scoring. Ramps are not ground: the sim only knows paving, sand and grass, so a new ramp needs a collision surface (see server design).

**Gameplay loop: stunt jumps**
1. About 10 stunt ramps around the map (a bridge lip, a quay ramp, the causeway rise, a rooftop-to-lot gap, a beach dune, a military runway ramp, a jet ski jump on the bay). Each has a launch zone, a landing zone, and a minimum distance. On the map they show as a faint "stunt" icon; a ramp's own paint (chevrons) marks the line.
2. Hit the launch zone fast enough, fly, and land inside the landing zone on the wheels (or on the hull, for a jet ski) without crashing, rolling or being destroyed. That is a **clean jump**. Pay is by distance and airtime: `cash = round(base + distance * k)`, e.g. $100 at the minimum rising to about $500 for a long one, paid through the wallet. Bonus: +25% for a landing within a tight "bullseye" zone.
3. **Slow-mo is a camera effect, not a sim change** (the server is authoritative, and slowing the sim would desync everyone): at launch the local player's camera pulls out to a cinematic chase, the sound low-passes and the view eases to about 0.35x *drawn* time for the effects and camera only (debris, particles, camera move). The car itself keeps its true speed. Anyone can skip it with a setting ("Stunt camera: off").
4. **Unique stunt tally:** each ramp pays full cash once per player per session and a quarter on repeats. A "Stunts 4 / 10" counter shows on the map screen and a short banner on each success. Completing all ten pays a bonus ($2,000, a tunable). Signed-in players keep the tally on the account through the same interface as `Wallet` (a `StuntLog` the persistence layer can hook into); guests keep it for the session. v1 ships session-only unless the owner wants accounts now.
5. Jumps count for any ground vehicle, bikes, and jet skis. Aircraft don't count (they fly).

**Gameplay loop: races**
1. **Four routes to start**, each with a start line (a ring and a timer board), 8 to 14 gates, and a finish:
   - **Harbor Loop** (cars): a loop through the mainland streets and over the causeway.
   - **Quay Sprint** (cars, short): a fast point-to-point along the East Quay and the Lantern Point road, with one stunt ramp in it.
   - **Bay Dash** (jet skis and speedboats): around the bay's buoys and under the bridge.
   - **Skyline Run** (aircraft: Black Hawk, Apache, F-35B, jet wing): from the military base up the coast, through the casino tower's gap and back, with gates in the air.
2. **Join:** drive, ride or fly into a route's start ring in an eligible vehicle. A prompt reads "Race: Harbor Loop. Wait for racers (2 / 10)" and starts a **30 s lobby timer**; each new racer resets it to at least 10 s, and the race starts at zero (or at once if the room's racers all press ready). One racer is a **time trial**: same rules, no opponents, kept as a personal best. Other players see the ring pulse and a countdown above it, and the room can see "Harbor Loop race starting" in the event feed, so friends can pile in. Max 8 racers per route per room.
3. **Race:** a 3-2-1 countdown with everyone held on the line (inputs ignored until GO). Gates are rings you must pass through in order. The next gate is lit, the one after is dim; a HUD shows the position (3rd of 6), lap time, checkpoint count and an arrow to the next gate. A gate missed isn't counted until you go back through it; there is no teleporting you forward. Laps: 1 for most routes (Harbor Loop can be set to 2).
4. **Finish and prizes:** the first through the last gate wins. The purse is paid by the server through the wallet when the race ends: 1st $1,000, 2nd $500, 3rd $250, with a participation $50 for finishing. A time trial pays $200 on beating the posted target and $0 otherwise, so solo laps can't be farmed (also capped to one pay per route per 5 minutes). The race ends 30 s after the winner finishes: whoever is still out is DNF. A results board shows names, times and positions; the best time per route in the room's session is shown at the start line board.
5. **Rules:** leaving your vehicle class for more than 10 s, dying, or driving more than 150 m off the route DNFs you. A destroyed or flipped vehicle gets a "Reset" (hold, 3 s) that respawns it at the last gate facing the next one, costing 5 s. No weapons restrictions in v1 (free roam is a sandbox; the police can still chase you). Ramming is allowed.

**Controls**
- Nothing new is needed to race: driving into the ring joins. A **Quit race** and a **Reset** action are held keys on desktop (a free key chosen at build time, and shown through `input-hints.ts`, never named by hand) and two small buttons on a phone shown only while racing (QUIT, RESET), each in the touch layout like the other contextual buttons. Prompts say "Drive into the ring to race" on every device.
- The slow-mo stunt camera is automatic. No input.
- Everything a prompt names has a phone control, as the rules require.

**Server and network design** (Online-ready rules apply)
- `shared/world/stunts.ts`: the ramp table (id, launch zone as an oriented box, landing zone, min distance, name) and `shared/world/races.ts`: the route table (id, name, vehicle classes, gates as a position, a facing (the pass direction) and a radius, laps, start line, purse). Both are constants and pure lookups, no state. A test checks every gate and ramp sits on a valid surface (ground, water or air) and that routes' gates are in a sane order and spacing (each within a max step).
- `shared/stunt.ts` and `shared/race.ts`: pure logic, deterministic, no wall clock (ticks). `crossedGate(prev, next, gate)` is a **swept test**: the segment from last tick's position to this tick's crosses the gate's plane inside its radius in the right direction, so a fast jet can't skip a ring between ticks. Stunt detection is a small state machine per vehicle (grounded, launched from ramp N, airborne ticks, landed ok/crashed).
- **Ramps as ground:** the cheapest correct approach is to model each ramp as a shared wedge in the same collision data the drawbridge leaves use, so prediction and the server agree. The sim's `launch()` already handles the departure from a raised surface; the spec reuses it and the existing tumble flight and landing code. A prototype step in the build must confirm cars leave a wedge at the right angle without a client misprediction, before more ramps are added. This is the main technical risk.
- `server/src/stunts.ts` and `server/src/races.ts`: room-owned (`Stunts`, `Races`) with `dispose()`, `step(tick)`, a per-room list of active races (route, state lobby/countdown/running/done, racers with `lastGate`, `finishTick`, `dnf`), built from the room's options and disposed through the room. No module state. Per tick work: for each racer (up to 8 per active race, at most a few per room) one swept segment test against the next gate only; for each vehicle near a ramp zone a few comparisons. Players only count if in a vehicle of the route's class (the server knows the vehicle).
- **Authority:** the server decides everything: join, gate passes, finish order, payouts. The client sends only `RaceAction` (quit, reset, ready). Positions come from the server's vehicles, never from client claims. Payouts go through `Wallet.give` with a reason string. Replays of an action are idempotent (the reset has a cooldown, quit twice does nothing).
- **Messages** (two or three, appended at the next free type, with round-trip tests and a protocol bump taken last on a fresh rebase because sibling threads bump too): `RaceState` (server to racers in that race, and to nearby players for the lobby board: route, state, countdown ticks, your next gate index, your position and lap, racer count, plus a result board on finish; names ride in event messages, not the 15 Hz snapshot), `RaceAction` (client to server), `StuntEvent` (server to that player: ramp id, result, distance, cash, tally). A single bit in the player snapshot marks "racing" so other clients can show a tag over racers (no strings). Late joiners get the active race list in the Hello (one small table).
- Disconnects: a racer who drops is DNF'd after the 30 s reconnect grace; a resumed player is back in the race if it still runs.
- No database or network calls in the tick. Account saves for the stunt tally and best times are async and batched.

**Client**
- `client/src/gates-view.ts` (shared by the skydiving thread): a gate is one **instanced torus ring** (about 48 triangles) with an emissive material and a scrolling stripe, no lights (the fixed point-light pool must not change, `lightKeyChanges` stays 0). Only the next 3 gates of the player's race, plus start rings within about 150 m, are instanced. Other racers see the same rings. Gate pass: a quick pulse and a sound.
- `client/src/race-hud.ts`: position, lap and gate counters, lap time, an arrow, the countdown and the results board. `client/src/stunt-view.ts`: the banner, the tally, the stunt camera ease.
- Ramp meshes are plain merged world geometry built in code from the ramp table (a ramp is a few hundred triangles: a wedge, chevron paint, side rails), in the cell of its position so they stream in and out with the world. Map: `mapPois` entries "Stunt" (ramps) and "Race" (start lines), placed from the layout (`shared/world/map.ts`).
- Audio: engine and a whoosh for the camera, a start tone, a gate beep, a cheer for a win. Free CC0 samples; each recorded in `CREDITS.md`.

**Performance and budgets.** Server: a handful of swept tests per tick plus a state machine per vehicle near a ramp, expected under 0.02 ms at 10 players, gated by the existing perf job. Client: rings are one instanced draw call, ramps merged per cell. The Low tier sits near its 800k triangle budget at the spawn, so no ramp or start line goes in the spawn view: all routes begin out of the spawn's camera range (the same gating as the sea and street content, `#636` and `#649`). Any addition that does enter a Low spawn view is paid for by a matching cut. No budget is raised and the 300 draw-call budget stays under main's 270.

**Tests**
- Shared: `crossedGate` (fast crossings, wrong direction, skipping, edges of the radius), stunt state machine (clean, crash, roll, too short, wrong vehicle), ramp and gate tables sane, codec round trips.
- Server: join and lobby timer, countdown holds inputs, order of gates enforced, finish order and payouts (once), DNF rules, reset and quit, dispose, time-trial payout cap, a stunt pays once then a quarter, aircraft don't count for stunts.
- E2E (real clients): two clients enter a route's ring, race starts, both pass the gates (scripted driving, the slow software renderer), the winner is paid and both see the result board. Screenshots: a ramp by day and night, mid-jump with the stunt camera, a gate ring, the lobby ring, the race HUD on desktop and phone, the results board.

**Open questions for the owner, with my recommendations**
1. **Prize sizes:** $1,000 / $500 / $250 for a race, $100 to $500 per jump. Right against the bank heist and casino? Recommended: start here, tune from play.
2. **Entry fee:** free to enter (recommended) or buy-in with a pot? A buy-in makes races feel serious but locks out broke players; skip in v1.
3. **Session or account tallies:** keep stunt tallies and best times per session in v1 (recommended) and move to accounts later through the persistence interface.
4. **Aircraft routes:** include Skyline Run in v1 (recommended, it is the showpiece, and the gate code is shared with skydiving), or cars and boats first?
5. **Police during races:** leave police on for racers who have turned them on (recommended, it is the player's own setting) or pause heat for racers?
6. **Slow-mo:** camera-only at 0.35x drawn time (recommended) or none?
7. **Race lobby size:** 8 racers per route, min 1 (time trial). OK?
8. **Build order:** ship stunt jumps first (one thread, a few days, and it proves the ramp collision), then races in a second PR on the shared gate code. Recommended.

**Rough size.** About 5 to 7 days for one thread, in two PRs. Stunts (ramp collision prototype, table, state machine, server hook, banner and camera, map icons, tests, screenshots): 2 to 3 days. Races (gate math, race server, messages, instanced rings, HUD and phone buttons, four routes, e2e and screenshots): 3 to 4 days. Risk: medium. The ramp-as-ground collision and prediction is the only unknown; routes through the air need playtesting for fairness; and the protocol bump will conflict with sibling threads, so the message types and version are taken last on a fresh rebase.

**Stunt jumps as built (branch `stunt-jumps`, awaiting the owner's go to merge).**
- Ramps are ground, not colliders: `shared/world/stunts.ts` (a wedge, 19 degree grade, 8 m long and wide, eased foot) feeds `PhysicsWorld.carGround`, and `vehicle.ts settle()` carries a car off the lip exactly as off a drawbridge leaf (same tumble flight and landing). The client predicts it with the same code. A solid block of half the ramp's height stops people walking through it.
- **Where:** the mainland and Harbor Key have no 80 m straight that is clear of buildings, props and traffic lanes (an automated sweep of the layout found none), so all four ramps stand on the base's airfield and runway edges (traffic can't launch off them, and a jet's wings clear them). A test checks every ramp's run-up, flanks and landing are clear. More ramps in town need either a traffic-free road or a closed street: the owner's call.
- **Jump rules:** `server/src/stunts.ts` starts a jump when a driver's car is in the air within 4.5 m past a lip, judges it on landing (on the wheels, no crash, health loss under 5%, at least 14 m), and pays $100 + $8 per metre past the minimum to $500, +25% for the landing circle, a quarter for a repeat, and a $2,000 bonus for the last new ramp. Wire message `StuntEvent` (type 51, protocol 120). Per-session tallies, not saved to accounts.
- **Slow-mo** is camera only (wider view and the camera swings out while the car is in the air); the sim is not slowed.
- Cars and bikes only: jet skis would need the boat model to launch off a ramp, and aircraft don't count.
- Marina Sprint (issue 717) was an existing five-gate time trial that the spec above missed; the races PR replaces it.
**Checkpoint races as built (branch `checkpoint-races`, awaiting the owner's go to merge).**
- Three routes in `shared/world/races.ts`: Harbor Loop (cars, two laps round the mainland's outer streets), Bay Dash (boats, three laps in the bay west of the causeway) and Skyline Run (aircraft, from the base's runway round the bay and the city towers; only in layouts with the base). Rings are `gate.ts` gates (swept crossing, so a fast jet can't skip one); each faces the way the course goes on, and at a corner the ring sits on the bisector.
- **Flow** (`server/src/races.ts`, all server-timed): driving a vehicle of the route's class up to the start line (16 m) opens a 30 s lobby (a late joiner keeps it open at least 10 s more), then a 3 s countdown with everyone held on the line, then the race. At most 8 racers; gates count only in order; a racer out of their vehicle 10 s is out; 30 s after the first finisher (or 5 min) the race ends and the board shows 12 s. Alone it is a time trial: $200 inside the route's target time, once per 5 min.
- **Pay:** $1,000 / $500 / $250 for the first three, $50 for the rest. **Reset** (T) puts a car or boat back on the last gate for a 5 s penalty (10 s cooldown, not for aircraft); **Quit** (Backspace) leaves (and a quitter on the line sits out 10 s). Both are buttons on a phone.
- Wire: `RaceState` (52) to each racer, `RaceAction` (53) back, protocol 120. The client shows the next three rings (one instanced draw) and a clock, place, lap and gate overlay; map pins mark each start.
- Marina Sprint (issue 717) is removed: its code, wire message and map pin are gone.

### Player bounties (spec, not built)

### Player bounties (built, in review)

The owner asked for a spec on 2026-12-04 (idea 1 of the "cheap wins" list), then said go with the recommended answers below. Built on branch `player-bounties` (PR open, not merged: the owner is testing it with the other features on a combined branch).

**As built, where it differs from the spec:** message type 48 (`BountyState`, `shared/net/bounty-codec.ts`, protocol 120) also carries the target's and killer's display names (printable ASCII, 16 chars), because the client has no roster of other players' names. The friend-kill rule is in `Bounties` (`hooks.friends`) but **not wired** to the accounts layer yet, so it is off. No sound yet. The marker is a DOM overlay (zero draw calls); the map pin is `MapUi.bounty`. Code: `shared/src/bounty.ts` (numbers), `server/src/bounties.ts`, `client/src/bounty-view.ts`.

**Idea.** In a Free Roam room the player who is winning gets hunted. Kill streaks and kill totals put a cash bounty on someone's head, the bounty grows while they stay alive, everyone sees who it is and where, and whoever kills them collects it. It is a catch-up mechanic as much as a reward: the leader becomes the target.

**Where it runs.** Free Roam rooms only (`mode === 'free'`, including the military start). Zombie rooms are off: kills there are zombies and the points shop already pays. Needs at least `BOUNTY_MIN_PLAYERS` (2) humans in the room, or there is nobody to claim it.

**Gameplay loop**
1. A player's **streak** is player kills since they last died (NPC and animal kills don't count, so nobody farms pedestrians). Player kills are those `Room.tallyOf(attacker).kills++` already counts, taken in the same `combat.onDeath` hook.
2. At **3 streak kills** (`BOUNTY_STREAK_START`) a bounty is placed on them: $1,000 to start. Each further kill adds $500, and each minute alive on the board adds $100, capped at $10,000 (`BOUNTY_CAP`). All numbers are constants in `shared/bounty.ts`.
3. Only one **top bounty** is public at a time (the largest). Others that qualify are kept silently and take over when the top one is claimed or the holder leaves. This keeps one clear target and one marker.
4. **Everyone** gets an announcement banner ("BOUNTY: Dana, $1,500") and sees a marker on the minimap and full map and a gold skull-and-arrow over the target in the world. The target gets a warning toast ("You have a bounty: $1,500") and a HUD chip with the amount, and is **not** shown their own marker.
5. **Claim:** whoever kills the target is paid the whole amount by the server, with a banner for the room ("Dana claimed Sam's $1,500 bounty"). Kills by explosion, car, fall or fire credit the attacker through the same `attacker` id combat already tracks, so they count. A death with no player attacker (suicide, drowning, NPC, zombie) pays nothing and **clears** the bounty.
6. **Survive:** the target can also lose the bounty by leaving the room (it vanishes, no payout) or by dying to nobody. There is no payout for surviving in v1 (see open questions).
7. A claimed bounty resets the target's streak, and the claimer starts their own streak at 1, so a revenge chain is natural.

**Anti-abuse**
- **No bounty trading.** The claimer can't be the target's friend-list entry or the same account (a signed-in player's friends are known to the server): a kill on a friend pays nothing and the bounty stays. Same account on two sockets is already refused by room joins.
- **Spawn and respawn protection** already exist; kills inside them don't count toward the streak.
- **Kill-trading cooldown:** the same victim killed again by the same attacker within 60 s doesn't add to a streak or place a bounty (stops two friends farming each other).
- **Min lifetime:** a bounty can't be claimed in the first 10 s after placement, so a kill that places it and a teammate's kill in the same breath don't double-pay.
- Cash is paid through the existing economy (`Economy.pay`) and so through the account `Wallet`; the bounty money is **new money** in v1 (not taken from the target), which is simplest and keeps targets from going negative. See open question 3.

**Controls and phone.** There are **no new controls**. Bounties are information, not an action, so nothing needs a phone button.
- Banners and the target chip are text/HUD only. Any hint that names a key goes through `input-hints.ts` (`pressHint`), though none is planned. The map marker works on touch exactly like the existing minimap (tap MAP to open the full map).
- The HUD chip is small (top centre under the wanted stars) and has to clear the iPhone notch and the PUBG-style controls: it sits in the safe area, not over the thumb zones. Checked on a phone-sized viewport.

**Server and network design** (Online-ready rules apply)
- `server/src/bounties.ts`, a room-owned `Bounties` class like `Drinks`: `streak` per player id, `board` (candidates with their amount and `placedAt` tick), and the public `top`. It takes `{ pay(id, amount), isFriend(a, b), now(): tick }` in its constructor, so no process globals. A `dispose()` is added to the room's disposal path.
- **Hooks into existing code:** `combat.onDeath` in `Room` (already there for tallies) calls `bounties.killed(victim, attacker, tick)`; `Room.removePlayer` calls `bounties.left(id)`. Nothing else changes in combat.
- **Growth** runs from the existing once-per-second step, not every tick. No database or network calls in the tick (rule 7). Bounties are **session-only**: not saved to accounts. Only the cash paid out goes through the `Wallet`.
- **Message:** one new server-to-client message, `BountyState`, appended at the **next free message type taken last, on a fresh rebase** (siblings are adding messages and a protocol bump too; today's highest is 32 `Topple`, `Join` is 64). Body: `kind u8` (0 = state, 1 = claimed, 2 = cleared), `target u16` (0 = none), `amount u32`, and for claimed also `killer u16`. Sent to the whole room on change only (placement, growth each ~5 s while a bounty is live, claim, clear) and as a **baseline to a joiner**. Round-trip test in `shared/net`. Names are not on the wire: the client resolves ids through the roster it already has (rule 6, no strings in the snapshot).
- **Marker position:** none sent. The client already interpolates every player in range from snapshots, so the marker follows the target. For a target out of snapshot range, the full map needs a position, so `BountyState` carries a coarse `x i16 / z i16` (4 m cells, refreshed each growth update, about 3 s stale), enough for a map pin and an arrow at the screen edge.
- **Authority:** the client never says who claimed what; the server decides from the kill. A forged message does nothing (the client sends none).
- **Tick cost:** one map lookup per player death and a loop over at most a handful of board entries once per second. Immeasurable against the budget, but a `perf:server` run with 10 bots is part of the PR.

**Client**
- `client/src/bounty-view.ts`, a world-session system that disposes with the world (rule 8): handles `BountyState`, draws the in-world marker (a billboard sprite from the existing HUD marker atlas, no new texture), adds the pin to the map (`map-ui.ts` already draws pins; a `bountyTarget` is one more layer, recoloured gold), and drives the banners and chip through `hud.ts`'s toast.
- Marker occlusion: shown through walls with a distance fade (the point is to find them), capped to one sprite so it adds one draw call.
- The banner reuses the toast; the claim banner is longer and uses the cash colour.
- Sound: a short sting on placement and a till bell on claim, reusing existing CC0 samples if one fits. Any new sample is added to `CREDITS.md`.

**Assets.** None new. One sprite from the existing atlas, one HUD chip in CSS, existing audio. No models, so no new texture memory and no change to the asset manifest.

**Performance.** One marker sprite and one map pin: well under one draw call to the Low budget (the spawn view stays under the 300 cap and main under 270). No lights are added (`lightKeyChanges` stays 0). No budget is raised. Medium first-download size is unchanged (no new assets). Server cost is above.

**Tests**
- Shared: constants, the amount curve (`bountyAt(streak, secondsAlive)` monotonic and capped), the codec round trip for every kind, truncation and a bad kind.
- Server (`bounties.test.ts`, `room.test.ts`): a streak of 3 places $1,000; each kill adds $500; time adds $100 a minute; the cap holds; a claim pays once and clears the board; an NPC kill doesn't count; a friend kill pays nothing; a repeat victim inside 60 s doesn't count; a target who leaves clears it; the next-largest bounty takes over; zombie rooms never run it; a joiner receives the baseline; a death with no attacker clears without paying.
- E2E: two real clients (plus a bot for the third kill): the bounty banner appears on both, the marker shows on the non-target and not on the target, the kill pays the claimer's cash and the claim banner shows. Screenshots: marker in the world, minimap pin, full map, target warning chip, claim banner, and all of it on a phone viewport.

**Open questions for the owner (recommended answers first)**
1. **Trigger:** 3-kill streak (recommended) or most kills in the room? A streak rewards skill in the moment; "most kills" makes one early leader a target forever. Recommended: streak, and a second tier for the room's overall kill leader later if wanted.
2. **Who sees the marker:** everyone, including the target's friends (recommended, simplest), or only non-friends?
3. **Where the money comes from:** new money (recommended, so the target never loses cash and there is no griefing) or taken from the target's wallet (more tension, more complaints)?
4. **Survival reward:** none in v1 (recommended). A payout to a target who survives five minutes is a good follow-up but invites hiding in a boat or a locked room.
5. **Hiding:** should a bounty target be revealed even in the casino, a mansion or on the military base? Recommended: yes, marker always on, since an unkillable hiding place would break the game. (Casino and base protections stay.)
6. **Police stars:** keep bounty and heat separate (recommended). A claim is a normal murder for the police system.
7. **Cap:** is $10,000 right against the other money sources (bank heist, safes, casino)? Recommended: start at that and tune after a play test.
8. **Opt-out:** a "bounties on/off" room setting is not planned. Recommended: no, they are part of Free Roam.

**Rough size.** About one to one and a half days for one thread: shared constants and codec with the protocol bump (two hours); the server `Bounties` class, room hooks and tests (half a day); the client marker, map pin, HUD chip and banners with phone checks (half a day); the e2e and screenshots (two hours). **Risk is low.** No new assets and no per-tick cost. The one real risk is the message type and protocol number clashing with the sibling threads' work (races, armored truck, photo mode and skydiving), so take the number last on a fresh rebase.


### Kill cam: parked (2026-12-05)

The owner said the kill cam "needs some work", so it is off for every player. The code stays (`client/src/kill-cam*.ts`, the `Death` event, the held snapshot buffer); it runs only with `?killcam` in the URL, and the settings toggle appears only then. Death is the plain MOGGED screen and respawn. Photo mode is unchanged. What the owner didn't like wasn't said; what the code shows:

- It replays from the held 48-frame snapshot buffer at 15 Hz, so the replay is choppy and the dead player is a stand-in model, not the real body.
- The crush respawn once left the player sunk half underground (#756): any rework must re-test a building-crush death.
- Deaths in bunches (Zombie Survival) made it default off there; Free Roam had it on by default.
- No headless screenshot ever proved the framing; check it in the real game before turning it back on.

### Photo mode and kill cam (spec, not approved to build)

The owner's pick from the cheap-wins list (2026-12-04): freeze the action, fly a camera, take a screenshot you can share, and a replay of how you died. **Spec only. Nothing here is built until the owner says go.** Both halves are client features: the server stays authoritative and gains one small event.

**Honest limit first.** This is an online game, so there is no real pause. "Freeze" means *your screen* stops advancing while the server keeps simulating, and your character stays in the world, standing still and vulnerable. Everything below is built around that.

**Phases**
- **K0 Photo mode core:** enter and leave, frozen view, free camera, hide the HUD, capture to a file. Phone controls included.
- **K1 Kill cam:** a short replay of your last seconds on the death screen, with the killer's name and weapon.
- **K2 Photo polish:** depth of field, a few colour looks, a frame guide, the game's mark in a corner, share sheet on phones.
- **Later (not v1):** clips (a replayed kill cam saved as a short video), a gallery of your shots, uploading to a shareable link.

**K0. Photo mode**
1. **Enter.** A key on desktop, an entry in the ☰ menu on phones (the HUD has no spare corner). Not available while dead, in a vehicle that is moving fast, in a casino game or a mini game that holds your input, or while under attack. It is a state of the client's input layer, not a new game mode.
2. **What freezes.** The client stops advancing its interpolation clock, so other players, traffic, water, particles and animation hold still. The camera is free and detached from your character, within a leash of 40 m from where you stood (so it can't scout the map for a rival). Day and night, and wind, hold with the frame.
3. **Your character** stands still and shows a small camera icon over its head to other players. The server marks you "photographing" (one bit in the player flags). If you take any damage, photo mode ends at once and the death or hit plays normally. No invulnerability: that would be an exploit.
4. **Controls.**

| Action | Keyboard and mouse | Phone |
| --- | --- | --- |
| Enter or leave | one key, picked from the free ones and printed by `input-hints.ts` | ☰ menu: Photo mode; a close button on screen |
| Look | mouse | right-side drag |
| Move the camera | WASD, Q and E for down and up | left floating stick, two buttons for down and up |
| Speed | Shift for fast, Ctrl for slow | a slow/fast toggle |
| Zoom (field of view) | mouse wheel | pinch |
| Roll | two keys chosen at build time from the free ones | a roll slider in the tool strip |
| Hide or show HUD and names | H | toggle in the tool strip |
| Take the picture | click or Enter | a large shutter button |

   Every prompt goes through `input-hints.ts` (`pressHint` and friends); no key is named by hand, and a test already fails on raw key names. Every action above needs a phone control, and the shutter and stick must clear the notch corners.
5. **Capture.** On shutter, render one frame at the capture size into an offscreen render target (the same `renderer` plus `readRenderTargetPixelsAsync` path `main.ts` already uses for the tower window views), encode as PNG or JPEG on a canvas, then hand it to the browser. This avoids `preserveDrawingBuffer`, which would cost every frame, and avoids the WebGPU canvas being cleared before `toBlob`. Capture size: the display size at the tier's resolution cap by default; an optional 2x "high-res" that is allowed only where the render target fits (16 MB at 1080p half-float, about 66 MB at 4K). Low tier: no high-res option.
6. **Delivery.** Desktop: a download (`game-photo-<time>.png`) and a copy-to-clipboard button. Phone: `navigator.share({ files })` where the browser supports it (iOS and Android Chrome do), otherwise the picture opens in a full-screen preview to long-press and save. No server upload in v1: it costs storage, moderation and bandwidth on a 0.5 CPU box, and none of it is needed to share a screenshot.
7. **Privacy.** Player names are on by default only if "Show names" is on; a toggle hides every name tag and the map. The filename and image carry no account, room or position data.

**K1. Kill cam**
1. **When.** On death, 0.4 s after the notice (the MOGGED text shows first, and the snapshot with the killing blow arrives), the view cuts to a replay of the last 2.5 s from a low cinematic angle behind and above the victim, the last second at half speed (built as 2.5 s, not 4: respawn is 4 s after the death and the whole replay takes 3.5 s real, so it ends as respawn is due), with "KILLED BY <name> · <weapon>" under it. Any press skips to the respawn. It never delays respawn: it plays inside the existing wait and ends when respawn is available.
2. **Self-kills and non-player kills** (a fall, drowning, a zombie, the police, a vehicle with no driver): the replay plays the same way and the caption names the cause ("Fell", "Zombie", "Police"). Zombie rooms: off by default, because deaths come quickly and in bunches.
3. **How it works, client side.** The client already holds a short buffer of recent snapshots for interpolation (about 100 ms). Built as: the interpolation buffer itself grows to 48 frames (3.2 s at 15 Hz) and is **held** (`SnapshotBuffer.hold`) for the replay while live snapshots keep filling a separate array, so there is no second ring. The replay is the same view code driven from that held buffer instead of the live one, with our own body drawn as a stand-in under a ghost id from the buffer's pose of us (the real one is dead where it fell and is hidden), with the camera placed by a small shot director (the victim, the killer if they are in the buffer, the bullet's line if known). Nothing is re-simulated, nothing goes to the server, and no extra server CPU is spent.
4. **Limits of that approach, stated plainly.**
   - The buffer has only what the client was *sent*, and interest culling drops far entities. A sniper beyond the cull range is not in it: the cut then shows the victim alone and the caption names the killer. This is fine, and matches what the player could have seen.
   - Debris, gore and particles are client-side effects that were not recorded, so a replayed explosion shows the entities but not the exact fragments. K1 replays them by re-running the seeded events that are already deterministic (destruction events carry seeds), and anything not seeded is left out. This is the biggest visual risk: it may look a little bare, which is why the replay is short and cut with a fast fade.
   - The first-person viewmodel and weapon sounds are not replayed; a short whoosh and the death sting play instead.
5. **Protocol.** The server already knows the attacker (`attacker` is passed through damage and blast calls in `combat.ts`, `charges.ts`). It does not tell the victim. Add one event, `Death`: victim id, killer id (0 for none), cause code, weapon id. It goes to the victim and to nobody else, so it adds no snapshot bytes. **Correction to the first draft:** the client keeps no roster of other players' names (only its own, from the Hello), so the killer's name rides in this event as printable ASCII (rule 6 allows text in events); the room leaves it empty and the game server fills it in from its socket names. Built as message type 60, `PROTOCOL_VERSION` 120. This is a new message type and a protocol bump with a round-trip codec test, so the K1 PR carries the `full-ci` label once it is otherwise done.
6. **Phone.** No controls: it is a view. A skip button in the corner, labelled through `input-hints.ts`.

**K2. Polish**
- Depth of field and a subtle vignette, **photo mode only**. Medium and High: a half-resolution bokeh pass built lazily on entering photo mode and released on leaving, so it costs nothing in play. Low: none.
- Four colour looks (natural, warm, noir, vivid) as a final grade on the capture and the live preview; a rule-of-thirds guide; an optional 16:9 or 9:16 crop frame for social sharing.
- A small, optional corner mark with the game's name from the single config string (never hard-coded; the name is going to change).
- Time-of-day is fixed in a room (`FROZEN_DAY_HOUR` unless `DAYNIGHT=1`), so there is no sun slider in v1. A local lighting preview is a later idea.

**Technical constraints**
- **Rendering:** capture must not add lights or swap the environment (fixed point-light pool: any re-key blacks out the world; `__game.lightKeyChanges` must stay 0). The bokeh and grade passes are post passes only. Pipelines build async, so any first-use bake sits inside `withSyncPipelines`, and the photo mode pass is warmed on the loading screen of its first use, not at the shutter press. WebGPU allows 8 vertex buffers per mesh: no new meshes are added.
- **Streaming:** a free camera can look at cells that are not loaded. The leash (40 m) keeps it inside the radius streamed for the player; cells are not force-loaded for it.
- **Lifecycle:** the photo state, the ring buffer and the pass are owned by the world session and torn down with it, so leaving a room returns to the home screen without a reload. Dropped clones call `releaseClone()`.
- **No server tick cost:** photo mode adds one flag bit; the kill cam adds one event per death.
- **Performance:** never raise budgets. While frozen the frame cost is the static scene plus the pass, no worse than standing still. Measure the capture spike (the render target at capture size) on the Medium tier and a phone, and keep the ring buffer under 4 MB, with a unit test that it allocates nothing after warm-up.

**Tests.** Vitest: the ring buffer (order, wrap, no allocation), the shot director's camera placement, the `Death` codec round trip, the photo-mode leash. Playwright (real clients, `?play`): enter photo mode, move the camera, take a shot and check the blob is a decodable PNG of the expected size, another client sees the camera icon and a hit ends it; kill a bot, check the kill cam caption names it. Per the quality rule, check both in the real game with screenshots: a framed photo at Medium and on a phone viewport, and a kill cam frame.

**Open questions, with recommended answers**
1. **Can you photograph while others can shoot you?** Recommend yes, with no invulnerability and an auto-exit on damage. Reject a pause or invulnerability: both break the shared world.
2. **Free camera leash.** Recommend 40 m with no collision, so the camera can pass through walls (simpler, and lets you shoot interiors). Alternative: collide with the world.
3. **Share to a link?** Recommend no in v1, share sheet and download only. Uploads need storage and moderation. Revisit with the feature-request system's account storage.
4. **Kill cam on by default?** Recommend yes in Free Roam, off in Zombie Survival, with a setting.
5. **Kill cam replay or live follow of the killer?** Recommend the replay above. A live follow of the killer is simpler but spoils where they are hiding, which the replay does not (it shows only what you were sent).
6. **Show the killer's position to the victim?** Recommend no (it would let a dead player relay it to a living friend by voice). The replay's camera stays on the victim.
7. **Watermark.** Recommend an off-by-default corner mark, configurable from the one name string.
8. **Photo key.** `P` is police, `Tab` is holsters, `J`, `K` and `L` are drones. Recommend a free key chosen at K0 build time from `input.ts` and never named by hand.

**Rough size.** K0 about two to three days, medium risk (the capture path on WebGPU and iOS Safari is where surprises live). K1 about two days, medium risk, `full-ci` label for the protocol bump. K2 about a day. The first useful version (K0 with desktop and phone controls, then K1) is about five days.

### Sawgrass Island, an Everglades-style swamp north of the keys (spec only: not built until the owner says go)

The owner asked for a bigger island "not too far north" of Palm Cay, Mangrove Key and Turtle Rocks, "like the Everglades". This is the plan. It builds after the keys (PRs #760 and #761, plus their caves PR) are merged, on main, and never on the keys' branches. Diagram: [`docs/glades-island.svg`](glades-island.svg). Name: **Sawgrass Island** (the owner's choice, 2026-12-05). The owner accepted every recommendation on 2026-12-05; see "Owner decisions" at the end of this section.

#### What the real place looks like (the realism target)

The Everglades are almost flat. A whole landscape changes with a few tens of centimetres of height. The pieces, from the sea inward:

- **Florida Bay flats:** milky green water 0.5 to 2 m deep over pale marl mud, cut by darker channels.
- **Mangrove coast:** a belt of red mangroves 50 to 150 m deep, standing on arching prop roots in the water. It is impassable on foot and by boat except through creeks. Black and white mangroves grow behind it.
- **Mangrove creeks and back bays:** winding tea-coloured channels 6 to 20 m wide and 1.5 to 2.5 m deep, sometimes closing overhead into tunnels. They open into a shallow brackish lagoon behind the coast.
- **Sawgrass prairie:** the "river of grass". Olive, tan and khaki sawgrass 1 to 2.5 m tall, standing in 5 to 40 cm of clear water over marl and golden periphyton mats, flat to the horizon.
- **Sloughs:** deeper, open-water bands (0.5 to 1 m) running north to south through the sawgrass, with lilies and spatterdock.
- **Tree hammocks:** teardrop-shaped tree islands a few tens of centimetres higher than the marsh: live oak, gumbo limbo, cabbage palm and a fern understory. Their blunt heads face upstream (north) and their tails trail downstream (south), because the water flows that way.
- **Cypress domes:** round stands of bald cypress in a wetter hollow. The tallest trees are in the middle, so the stand reads as a dome from outside. Inside are knees, Spanish moss, bromeliads and a dark alligator hole at the centre.
- **Wildlife:** alligators (basking on banks, floating with eyes and snout above the water), wading birds (great egret, great blue heron, roseate spoonbill, wood stork, anhinga drying its wings), and fish and manatees in the creeks.
- **Visitor infrastructure:** a ranger station on a low shell mound, a timber boardwalk loop over the marsh, an observation tower, an airboat dock.

Nothing here is above about 2 m except the shell mound and the trees. That flatness is what makes it read as the Everglades rather than another key.

#### Size, position and clearances

- **Island envelope** (the mangrove coast's outer edge): about **x 820..2230, z -990..-2990**. That's a main body about 1.4 km across, with a lobe to the south-west and a north coast that slants away to the north-west, plus a **north-east arm** about 400 m wide that runs another 700 m north beside the channel and hooks west at its tip. No side runs straight or square to the axes. It's about 1.3 km² inside the coast, with outlying islets reaching x 760..2225 and z -985..-3060. Palm Cay, the biggest key, is 440 m long. **It's a swamp first** (the owner wants alligators). Roughly 40 % of the inside is sawgrass marsh, 20 % cypress swamp and domes, 20 % mangrove belt, 15 % open water (lagoon, creeks, sloughs, gator holes and ponds) and only about 5 % dry ground (hammocks and the mound). Nearly everywhere you stand, you're standing in water.
- **To the keys:** the south coast's points (about z -990) and the southern islets (about z -985) are about 450 m north of the keys' north shores (about z -532), and about 280 m past the foot of the cay bank's fall (about z -722). Close enough to see each other, far enough that each still reads as its own island.
- **To the highway:** about 1 km north of the deck (z ≈ -9). The deck is far above the water here, so it doesn't matter for boats either way.
- **To the cruise channel (x 2400..2600):** the east coast stops at x 2190, its farthest islets at x 2225, and the shallow flat in front of them at x 2300, so the channel keeps 100 m of open water and its full 200 m width, 80 m clearance and 15 m depth (the existing channel test must still pass).
- **To the far land:** no backdrop region stands on the site. The nearest far land is Northgate (x ≤ 452, z ≤ -1160) and Palm Isle (x 50..279, z -905..-1025), 490 m or more west. There is no "wild mangrove keys" region north of the keys to drop; the only mangrove regions in `regions.ts` are Pelican Key and Heron Key, far south (z 590..910), and they are untouched.
- **Why not bigger:** the arm already takes the island 2 km north to south. Filling out the whole 2 by 1.3 km box would nearly double the vegetation streamed and the server heightfield, and spread a fixed number of animals thin. As drawn it's several minutes of walking and a long airboat run up the arm. If it feels small, the design grows north, because the bounds annex below only has to move its north wall.

#### Coastline: irregular, like the real mangrove coast

The Everglades coast isn't a smooth shore. It's a ragged edge of mangrove points, bights and creek mouths, with a scatter of small mangrove islets offshore (the Ten Thousand Islands look). The island follows that:

- **Drawn corners, then seeded splits:** about 60 hand-placed corners, none aligned to the axes, give the big shapes, and `regionCoast`'s midpoint splits (roughness about 0.3, down to about 8 m) add the wander. That's rougher than the keys (0.12 to 0.2), because a mangrove fringe is ragged at every scale.
- **Big shapes:**
  - A **south-west lobe** reaches to x 820, and the **north coast slants** from the arm's foot (about z -2230) down to the north-west corner (about z -1880), so the main body is a rough pentagon, not a box.
  - A **west bay** cuts about 200 m in at z -1460..-1610. The west creek leaves from its head toward the lagoon.
  - A **south bight** beside the lagoon.
  - The **station peninsula** in the south-east.
  - An **east cove** at the mangrove tunnel's mouth, and a second, deeper bay on the east side at z -1560..-1660.
  - The **north-east arm**: a 700 m tongue of sawgrass running north from the north-east corner, mangrove-lined, ragged on both sides, with a creek down its length (from a mouth at its tip to the prairie), two hammocks, a cypress swamp and a cypress dome. The tip hooks west round a small bay. Its east coast stays at x 2230 or less, so the flat stops at x 2300, 100 m short of the channel.
  - A **north bay** at the north creek's mouth, in the crook between the arm and the main body.
  - Smaller bights all round.
- **Islets:** about 13 mangrove islets, 10 to 50 m across, scattered off the west, south, east and north coasts and inside the west bay. Each is a little roughened blob of mangrove with no dry ground; the thickets block them like the coast. None is closer than 100 m to the channel's edge, and boats can pass between them over the flat.
- **The mangrove belt** follows the coast inward at 50 to 150 m, so every bay and point is mangrove-lined, and the sawgrass shows only behind it.

#### Sea bounds: an annex, not a bigger rectangle

`BAY_BOUNDS` (x -536..5165, z -810..520) is one rectangle. Pulling its north wall to z -3300 across its whole width would take in Northgate's coast, Bird Key and Palm Isle, which are scenery, not playable. So:

- **`SEA_BOUNDS` becomes a union of rectangles:** today's bay plus a **north annex at x 560..2720, z -3300..-810**. The annex's east edge takes in the cruise channel, so boats can run north beside the island in deep water. Its north wall stands 320 m past the arm's tip (`AIRSPACE_MARGIN` is 320).
- **What changes:**
  - `inBay` tests membership of any rectangle.
  - `physics.ts` builds the invisible walls round the union's outline (an L-shaped polygon: the walls of each rectangle minus the shared stretch).
  - The airspace takes in the annex.
  - `offshore.test.ts` checks each wall against far land per edge, not just once per side.
  - `BACKDROP_BAY` is unchanged, so far regions don't move and bay sea content (reefs, smuggling drops, sharks) doesn't spread north.
- **Northgate** stays scenery. Its east coast (x 452) is about 110 m outside the annex's west wall. That's the same as Bird Key's 90 m off today's north wall, a gap already accepted.

#### Seabed and water: one bank from the keys to the glade

The open sea north of the cay bank is about 59 m deep. Real Florida Bay is a shallow mud bank all the way to the mainland, so a deep trench between the keys and the glade would look and feel wrong. A new import-free module `shared/world/glades-bank.ts` (the pattern of `cay-bank.ts`) gives `gladesBedY(x, z)`, and `deepSeabedY` takes the highest of the open seabed, the cay bank and this bed:

- **Bridge flat** between the keys' bank and the glade: 9 m (the cay bank's depth) rising to about 3 m, so the water lightens on the way north.
- **Glades flat:** 0.6 to 2 m deep, 150 to 250 m out from the mangrove coast, with pale marl, seagrass patches and a few mud banks that dry at 0.1 m.
- **Entry channel:** marked by dayboards like the keys' landings, dredged to 2.5 m. It runs from the flat's south edge (about x 1760, z -760) to the ranger station's basin, so every boat we have (the Paloma keel is 0.78 m) can reach the dock.
- **Inside the coast**, heights below are depths under the water level, which is world y -0.9 (`WATER_LEVEL`):

| Ground | Water depth | On foot | Boats that float |
|---|---|---|---|
| Sawgrass prairie | 0.05 to 0.4 m | wade, slow (see below) | airboat only |
| Sloughs | 0.5 to 1.0 m | wade, slower | airboat, jet ski (keel 0.25) |
| Cypress swamp | 0.3 to 1.0 m, among trunks and knees | wade, slow; no boats past the edge | none (trees too close) |
| Gator holes and ponds | 1.0 to 1.5 m | swim in the middle | airboat, jet ski |
| Lagoon | 1.2 to 2.0 m | swim | everything but the Paloma in places |
| Mangrove creeks | 1.4 to 2.5 m | swim | jet ski, RIB, speedboat; Paloma only in the main creek |
| Hammocks, domes' rims, shell mound | 0.2 to 3.5 m above | walk | none |

The falls stay gentle, at most 1 m over 10 m, so boats ground on a slope (`boat.ts` already rides hulls up a rising seabed and lets the prop lose its bite) instead of hitting a step.

#### Land versus water: the main engineering decision

The keys model an island as an `isle` land whose relief is at or above 0 inside its coast; everything outside the coast is water. A wetland breaks that, because most of its "land" is under a few centimetres of water. Two ways to model it:

- **A. One big wet `isle`:** the whole island is a land whose relief dips below the water level. Every system that asks "is this water?" through `insideLand` / `onLandOrWall` would then have to ask "is the ground below the water level here?" instead. That touches boats, swimming, fish and sea life homes, the water shader's land mask, shore foam, bullet and blast splashes, vehicle sinking, dog swimming and the map. Many systems, each a chance of a bug.
- **B. (Recommended) Water is water, land is land:** the marsh, sloughs, creeks and lagoon are sea with a very shallow bed (`gladesBedY`). Only the dry ground is land: each hammock, the shell mound and the dome rims are small `isle` lands with a `relief`, built exactly like the keys (`regionCoast` outlines, `bankNoise` relief, `isleField` heightfield, `CAY_LANDS`-style `GLADES_LANDS`). The boardwalk and docks are piled lands like the keys' jetties (`landingLand`).
  - Boats, splashes, sinking, fish and the water surface then already behave correctly.
  - The one new rule is **wading on any shallow bed**: inside the glade's bounds, a walker whose bed is less than `SWIM_DRAFT` (1.25 m) down stands on it and wades (`wadeSpeed`), and swims deeper than that. Today only beaches allow that (`beachGround`), and `overOpenWater` (`fall.ts`) drops anyone standing over open water into a swim. Both gain one bounded check: inside the glade's box, ask `gladesBedY`.
  - Underfoot, the character controller needs a floor, so the bed under the shallows gets heightfield colliders in 256 m tiles at 2 m spacing (the `isleField` format).

B keeps the sea's existing behaviour everywhere else and confines the new rule to one box, so it's the recommendation. Phase 1 proves it with tests before any vegetation goes in.

**Moving through it** (all server-authoritative; the client predicts as it does today):

- Walking in the marsh is slow on purpose, which is the reason to take an airboat. Wading speed falls with depth as on beaches, and dense sawgrass adds drag (to about 60 % of walking speed). The boardwalk and hammock trails are full speed.
- Swimming starts at 1.25 m, as everywhere. Creeks and the lagoon are swum.
- **Mangrove thickets block walkers and boats** (true to life). The belt's inner and outer edges get chains of cuboid colliders about 25 m long, roughly 320 static colliders in total, with gaps at creek mouths and the boardwalk. They're in a movement-only collision group, so bullets and rockets still pass through the foliage.
- **Cars can't get there:** there's no bridge. Helicopters land on the station's pad. Jetpack, wingsuit and parachute work as anywhere.

#### Layout (diagram)

- **South coast, the arrival:** the entry channel leads to a dredged basin with the **ranger station** on a shell mound (3.5 m, the island's high point, like a Calusa mound) at about (1800, -1060).
  - A two-room timber station on stilts (a walk-in kit building, no interior props in phase 3) and a fuel dock.
  - The **airboat rental** shed with three airboats (they respawn like jet ski rentals).
  - A helipad, map board and signs.
  - Boats tie up at a 60 m timber dock with 2.5 m of water at its head.
- **Station creek** (main creek, 12 to 20 m wide, 2.5 m deep) runs north from beside the basin through the mangrove belt into **the lagoon**, about 260 by 150 m and 1.2 to 2 m deep, at about (1550, -1300).
- **West creek** (8 to 12 m, 1.6 m deep) winds from the west coast (about x 945, z -1500) to the lagoon. It's the back way in.
- **Mangrove tunnel** on the east side (4 to 6 m wide, 1.4 m deep, canopy closed overhead): jet skis and swimmers only. It runs from the coast near (2170, -1400) into the prairie.
- **North creek** from the north coast (about 1650, -2225) into the long slough, the way in for anyone coming down the channel.
- **The marsh** fills most of the middle. Sawgrass is broken everywhere by water: four sloughs run north-west to south-east into the lagoon and the creeks, joined by cross channels, so a swimmer or jet ski can thread through.
- **Cypress swamp:** three areas of standing water 0.3 to 1 m deep under bald cypress, thick with knees, moss and dark pools. The big **west swamp** is about 220 by 380 m behind the west bay. There's a **strand** across the middle north and a swamp on the north-east arm. It's slow, dim and close-quartered: the best alligator ground.
- **Gator holes and ponds:** about 20 open ponds, 15 to 45 m across and 1 to 1.5 m deep, scattered through the marsh and swamps, each with a muddy bank. Real alligators dig and keep these open, so every one is a place to find them.
- **The lagoon** is bigger (about 380 by 210 m), with ragged shores.
- **Hammocks** (about ten, 25 to 180 m long, heads north; three of them on the north-east arm): the big one, **Gumbo Limbo Hammock**, is about 180 by 70 m at (1300, -1750), with a trail through it and the **smuggler's camp** (below).
- **Cypress domes** (five, 35 to 60 m in radius) at about (1850, -1450), (1200, -1950), (1700, -1950), (1050, -1750) and (2030, -2820) near the arm's tip, each with an alligator hole in the middle.
- **Boardwalk loop**, about 1 km of piled timber 2.4 m wide and 1 m above the water: from the station north through the mangroves, out over the prairie, round the edge of the nearest cypress dome, to a **15 m timber observation tower** at about (1760, -1620), and back past a hammock. Rails are drawn on Medium and High only and a continuous upstand on Low (the highway's trick).

#### Arriving by boat

- **From the city:** the marina, East Quay rental desk and jet ski rentals are all in the bay. Run north under the highway deck (high here), past the keys, then follow the entry channel's dayboards to the station dock. It is about 2 km from the marina, about a minute on a jet ski at 36 m/s.
- **From the keys:** Mangrove Key's landing is about 700 m from the station. It's the natural hop.
- **From the channel:** boats running north up the cruise channel turn west into the north creek.
- **Map:** a dashed "Entry channel" route, the creeks drawn as water, and markers (`mapPois`) for Ranger station, Airboat rental, Observation tower, the boardwalk (dashed trail), Gumbo Limbo Hammock and the creek mouths. Waypoints over water stay straight lines, as today.

#### Airboats (proposed, a natural fit)

Honest view: the airboat is the right signature vehicle. It is the only real craft that crosses sawgrass in 10 cm of water, it is iconic to the place, and it gives the slow marsh a reason to exist. The risk is small: it is a boat spec, not a new physics model.

- **Handling** (`BoatSpec` plus one flag):
  - Flat hull, keel 0.08 m. The aerial propeller pushes the same whatever the depth, so it never "loses its bite". It steers by air rudders behind the propeller, so it barely steers at idle.
  - It has no brakes (true to life): you cut the throttle and slide. **A small reverse** (owner decision, for playability): holding the brake reverses the propeller's pitch at about a quarter of forward thrust, enough to back off a bank or out of a dead-end creek, never enough to stop short.
  - It slides sideways in turns. Top speed is about 18 m/s on water and open marsh.
  - **New: marsh glide.** Over the glade's bed it skims wet sawgrass and mud with only a little more drag. On dry hammocks and the mound it grinds to a stop, and mangrove thickets stop it like a wall. Elsewhere it is an ordinary (fast, skittish) boat.
- **Seats:** a raised driver's seat in front of the prop cage and a bench for three passengers (the passenger seat system).
- **Model:** a CC0 or CC BY airboat if one meets the look bar. Otherwise authored in code from the hull, cage and propeller (the cash van and mangrove roots were done this way). Recorded in `CREDITS.md`.
- **Audio:** the loud aircraft-propeller drone that defines airboats (CC0, freesound). Distance falloff matters here, since it carries a long way across open marsh.
- **Phone controls:** the existing boat controls (floating joystick plus throttle) and the existing enter/exit button. Renting uses the existing interact button, with prompts through `input-hints.ts`.
- **Netcode:** a new `VehicleModel` plus spec. It changes prediction, so it gets the `full-ci` label and a two-player e2e.

#### Wildlife

- **Alligators (server, like sharks and dogs): the island's main draw.** About 16 to 20 per room, sized from the room's options, not a global.
  - **Where they live:** every gator hole (one or two each), the cypress swamps, the lagoon's banks and the creeks.
  - **What players see:** a big bull bellows in the west swamp, and babies (cosmetic, client-only) cluster at one nest mound.
  - **Danger gradient:** the boardwalk and hammocks are safe. Wading in the marsh is risky near holes, and swimming in the swamp or creeks is dangerous.
  - **Watching them:** the boardwalk crosses one gator hole on a viewing platform.
  - Behaviours: bask on banks and dome rims, float with only eyes and snout above the water, cruise slowly in creeks and gator holes.
  - They lunge at anyone wading or swimming close, and bite and drag (a death roll). On land they mostly retreat unless cornered.
  - They're simulated only within about 250 m of a player (so 20 gators cost no more than 10 when one player is there) and parked on deterministic spots otherwise, so the tick cost is zero when nobody's there.
  - Shootable. Bullet kills bleed, and only explosives burst them apart (the sea life rule).
  - They go in the snapshot as a compact section (no strings), with a protocol bump.
  - Model: a CC BY scan or sculpt if one meets the bar; rigged with the existing Blender tooling.
- **Wading birds (deterministic, like the seagulls):** egrets, herons, spoonbills, storks and anhingas.
  - They stand and stalk in the shallows and perch in hammock trees, posed from the tick.
  - They flush and fly when someone comes within about 15 m, which is client-side and never synced. Shots go through the existing bird path.
  - Models: CC0 or CC BY; flight cycles where they exist, otherwise authored.
- **In the creeks:** manatee homes may include the lagoon and main creek (realistic). Snook and tarpon would be new species in `docs/FISH.md` later, so rod fishing works from the dock. Sharks don't enter water under 2 m (keeps them out).
- **Ambient audio:** wind through grass, frogs, insects, bird calls, distant airboats. Sounds come from a few positioned sources and the existing ambience bed, with no per-plant emitters.

#### Look and rendering (realistic, not cartoon)

- **Ground and water:**
  - The bed's ground shader blends marl, periphyton, mud and peat with sawgrass litter by depth and zone, using existing KTX2 material sets where they fit and new CC0 sets (Poly Haven / ambientCG) otherwise.
  - The water shader gets the glade's tint (clear and golden in the prairie, tea-brown in creeks, milky green on the flats) as **uniform-driven zones in the same material**, so no shader is re-keyed when the camera arrives.
  - No shore foam on mangrove coasts, which have no surf.
- **Sawgrass:**
  - **Near:** instanced alpha-tested cards baked from a photographed grass clump (the keys' scrub-card pipeline, `make-cay-scrub.ts`), in rings round the camera: Low 35 m, Medium 80 m, High 120 m. Wind sway is driven by shader time, and the cards dither-fade at the ring's edge.
  - **Far:** a terrain colour and a normal-mapped "grass canopy" texture to the horizon.
  - Honest note: a photoreal, fully geometric sawgrass horizon a kilometre deep is past what a browser can draw at these budgets. The near ring plus a well-shaded far canopy is the closest reachable. Ground-level screenshots will look right; from altitude the far prairie will read as a textured surface, much as it does in any open-world game.
- **Trees:**
  - Red mangrove reuses the keys' procedural prop roots with a canopy shell.
  - Cabbage palms reuse `marina-palm` sets if they read as sabal palms; otherwise a CC0 sabal.
  - Live oak and gumbo limbo come from Poly Haven CC0 trees.
  - Bald cypress with knees and hanging Spanish moss cards: a CC0 source if one exists, otherwise built in code in `tools/assets`.
  - Every species gets full mesh near, a cross-billboard or baked impostor mid-range, and is part of the squeezed far proxy beyond.
- **Atmosphere:** shimmer over the open prairie (`screenOnly()`, so it doesn't freeze water reflections), slight humid haze. The day is frozen at 14:00 by default, so the look targets a bright afternoon.
- **Night (when `DAYNIGHT=1`):** the station and tower glow from emissive lamps and baked pools. **No new scene lights**, and `__game.lightKeyChanges` stays 0 (the fixed light pool).
- **Vertex buffers:** instanced grass and trees pack per-instance data into `instanceMatrix` plus one packed `vec4`, keeping every mesh well under WebGPU's 8-buffer limit (WebGL hides the bug, so the existing buffer-count test must cover the new meshes).
- **Shadows:** grass cards don't cast shadows, which would be square (a keys lesson). Trees cast them on Medium and High.

#### Performance and streaming (no budget is raised)

- **At spawn (Low < 800k triangles, and main is already near it):** the island is about 2 km away, past the far plane. It appears only as a coarse proxy squeezed into the skyline's far layer, like the keys: target under 1.5k triangles and 1 draw, with a matching cut if the Low spawn count or the draw report (270) moves.
- **Medium first download (about 0.65 MB of headroom): nothing.** Every glade asset (grass cards, trees, airboat, alligator, birds, audio) loads by range, like the base's models (`BASE_MODEL_RANGE`): first fetch at about 900 m, KTX2 textures, meshopt geometry.
- **Cells:** the island streams in 128 m cells. Each cell owns its instanced grass, trees and colliders and frees them in `dispose()`. Cell ground builds a few rows per frame (the keys' approach), so arriving doesn't stall.
- **New perf positions** with the same budgets as everywhere else (Low 800k triangles and 300 draws, Medium texture and memory budgets): station dock, prairie from the boardwalk tower, inside a cypress dome, the main creek, and the island from 120 m up in a helicopter. Plus a soak loop that flies over the island and leaves, so a leak shows as growth.
- **Server (0.5 CPU / 512 MB):**
  - The bed's heightfield tiles (about 1.7 MB per process) and the hammock fields are built once per process and memoised, as `isleField` already is. In production they are built during warm-up, so room creation doesn't wait for them (a room-leak test once timed out on a slow build).
  - `gladesBedY` uses a grid index over creeks and sloughs, so a lookup is constant time, not a scan of polylines.
  - Alligators sleep without players near. Birds cost nothing until shot.
  - Measured with `pnpm perf:server` before and after each server phase. Memory (about 340..400 MB in use at 3 players) is the limit to watch.
- **No database or network in the tick, everything owned by the `Room`:** alligators, airboat rentals and bed colliders are created and disposed through the room.

#### Test plan

- **Vitest (shared):**
  - Clearances: the island and its flat stay at least 100 m from the channel's edge; the channel's 15 m depth and 200 m width tests still pass. At least 230 m from the cay bank's fall and 400 m from the keys' shores, and 900 m from the highway deck.
  - Bounds: the annex walls are at least 90 m from all far land.
  - Depth table: the prairie is 0.05..0.4 m deep, creeks at least 1.4 m along their whole length, the entry channel and basin 2.5 m.
  - **Boat reachability:** a hull of keel k can sail from the bay to the dock (every boat), to the lagoon (jet ski, RIB, speedboat) and across the prairie (airboat only), checked by flood fill over the bed.
  - The boardwalk and trails are walkable both ways with no climb over 18 degrees.
- **Vitest (shared/server sim):**
  - A walker wades at the right speed by depth, starts swimming at 1.25 m and stands up again shallower.
  - A walker over the prairie never drops into a swim (`overOpenWater`).
  - Thickets stop a walker and a boat, but not a bullet.
  - An airboat glides over wet sawgrass, stops on a hammock and is blocked by mangroves.
  - An alligator lunges at a wader and sleeps with nobody near.
  - The room disposes everything.
- **e2e (`full-ci`):** two clients. One drives an airboat from the station across the prairie with the other aboard; the passenger sees it smooth with no snapbacks. A wader and a swimmer meet an alligator.
- **Perf:** the new positions above, and spawn unchanged within noise.
- **Screenshots (the quality rule), Low and Medium:**
  - Arriving up the entry channel.
  - Station dock.
  - Boardwalk over the prairie.
  - Inside a cypress dome.
  - The mangrove tunnel.
  - An airboat at speed.
  - Alligators and birds.
  - The island from the keys and from a helicopter.
  - The map.

#### Phases (one PR each, each merged on CI as usual)

0. **Prerequisite:** the keys (#760, #761, the caves PR) merged on the owner's word. This plan reuses their `Land.relief`, isle heightfield, card baking and mangrove roots.
1. **Geography and water:**
   - `shared/world/glades.ts`: the outline via `regionCoast`, creeks and sloughs as polylines with widths and depths, hammock, dome and mound definitions, and `GLADES_LANDS`.
   - `glades-bank.ts` (`gladesBedY`), wired into `deepSeabedY`.
   - `SEA_BOUNDS` with the annex, its walls and the airspace.
   - Wading on the shallow bed and the bed's heightfield tiles. Thicket colliders.
   - Client ground and water tint, plus the far proxy.
   - Map outline, creeks and entry channel.
   - No vegetation yet. Screenshots of bare terrain and water to check the shape.
2. **Vegetation:**
   - Sawgrass rings and the far canopy.
   - The mangrove belt, hammock trees, cypress domes (knees, moss) and impostors.
   - Range loading. The new Low and Medium perf positions.
3. **Ranger station, dock, boardwalk and tower:** dayboards along the entry channel, signs, helipad, map markers and the night glow.
4. **Airboat:** model, spec and marsh glide, rental shed, audio, seats, phone controls, and the two-player e2e (`full-ci`).
5. **Wildlife:** alligators (server, snapshot section, `full-ci`), wading birds, manatee homes in the creeks, ambient audio.
6. **Smuggler's camp:** the camp, the plane wreck, the stash, glade drops and the buyer at the camp dock (below). Server and message changes, so `full-ci`.
7. **Polish:** the full screenshot pass and hunting for ugliness, the soak.
8. **Follow-ups, each its own small PR (the owner liked all of them):** the airboat race, the fishing dock and, last, the sawgrass fire (below).

#### Smuggler's camp (the main reason to go)

The ruined hunting camp on Gumbo Limbo Hammock is where smugglers work now. It ties the island into the drug-drop smuggling run (`server/src/smuggling.ts`) rather than adding a second economy.

- **The place:**
  - A sagging stilt shack, a plank dock on the slough, fuel drums, a dead generator and a hand-painted NO TRESPASSING board.
  - The wreck of an old twin-prop drug plane, half-sunk nose-down in the gator hole beside the camp, tail up and overgrown. It reuses the smuggling run's plane model (`smuggler-plane`) with a weathered, mossy material and broken pieces. No new download beyond what the run already fetches, and only by range.
  - It's lit at night by an emissive lantern only, not a scene light.
- **Glade drops:** every third drop in a free-roam room (a parameter of `SmugglingRun`) comes in over the island instead of the sea.
  - The plane runs low across the marsh by the camp, and the warning banner names "the swamp on Sawgrass Island".
  - Floaters land on the sawgrass, where they sit on the water's surface. Sinkers go into gator holes and the cypress swamp (1 to 1.5 m down).
  - Taking them works exactly as at sea (on contact, first to touch wins; nothing new on phones). The difference is how you get there: an airboat is fastest, wading is slow, and swimming means passing the gators.
  - The police boats can't follow into the flats (the refuge rule below). The carrying star floor still applies, so the 4-star helicopter can reach you, and the land pursuit takes over once you're back in the city.
- **The buyer at the camp:** for glade drops, the buyer waits in an airboat at the camp dock instead of at a city spot. The run's rules hold: you deal by getting close, and he won't deal while police are on you.
- **The stash:** a footlocker in the shack holds a smaller cut of cash, which refills 20 minutes after it's taken. Like the heists, it **pays instantly on grab**: you walk up and press interact, with the prompt through `input-hints.ts` and a phone button.
- **Gators:** three or four alligators keep to the wreck's gator hole and the slough. The camp is the most dangerous place on the island to swim.
- **Tests (Vitest):**
  - The drop schedule picks the glade every third drop.
  - Glade packages land on the bed (floaters at the surface, sinkers on the bottom).
  - Patrol boats aren't sent past the flat's edge.
  - The camp buyer deals only for glade drops.
  - The stash pays and refills.
  - Zombie rooms have no drops.

#### Follow-ups (the owner liked all of them; after the camp, in this order)

1. **Airboat race:** a checkpoint course from the station dock through the main creek, across the marsh, up the north-east arm and back. It uses the existing race system, airboats only.
2. **Fishing dock:** rod fishing from the station dock and the creek mouths. Snook and tarpon would be added as new species in `docs/FISH.md`.
3. **Sawgrass fire:** Molotovs and the flamethrower can light dry sawgrass, and it spreads downwind and burns out to blackened stubble that regrows. Guns never start fires (the existing rule). It's the costliest follow-up (a server fire grid over the marsh, smoke and burn decals within the Low and Medium budgets), so it goes last and gets its own perf check.

#### Owner decisions (2026-12-05: "All of your ideas for Sawgrass Island are good")

1. **Name:** Sawgrass Island.
2. **Size and spot:** as drawn. An irregular island about 1.4 km across and 2 km north to south (x 820..2230, z -990..-2990, the north-east arm included), about 450 m north of the keys.
3. **Airboats:** yes, free to rent at the station, with a small reverse (above).
4. **Alligators:** dangerous in the water (lunge, bite and drag), shy on land. No crocodiles.
5. **Marsh walking:** slow in the sawgrass (about 60 % of walking speed), so the airboat matters. The boardwalk and trails are full speed.
6. **Reason to go:** the smuggler's camp first, then the airboat race, the fishing dock and the sawgrass fire as follow-ups.
7. **Police:** a refuge from police boats for now. Only the 4-star helicopter reaches the island, and there's no wildlife-officer airboat.

Still the owner's call: **when to build.** Nothing is built until the owner says go, and the plan has it start after the keys merge.

### Burmese python hunt on Sawgrass Island (spec only: not built until the owner says go)

Burmese pythons are real in the Everglades, invasive, and a big problem there. Florida pays contractors to remove them (the South Florida Water Management District's Python Elimination Program and the FWC's programs) and runs the yearly Florida Python Challenge. On Sawgrass Island they are **something you hunt, not another monster**: they hide, they mostly try to get away, and they only fight when you grab or corner one. A catch pays a bounty by length, like the real program.

#### What real pythons do (the realism target)

- **Hidden almost all the time.** Their blotched brown pattern disappears in sawgrass, leaf litter and the shade of hammocks. Hunters find most of them crossing or basking on levees, trails and bank edges, often in the cool of morning and evening, not out in the open marsh.
- **Slow on land.** Big pythons mostly crawl in a straight line (rectilinear: the belly scales ripple backwards and the body glides forward like a caterpillar, about 0.3 to 0.5 m/s). They use side-to-side waves (lateral undulation) when they hurry, in loose grass and when they swim. They swim well, head just above the water.
- **Not aggressive to people.** A python that's approached flees into water or thick grass. Cornered or grabbed, it rears into an S-coil, hisses and strikes. The bite is painful but not venomous. A big one (4 m and up) can wrap a person, which is why hunters grab the head first and work in pairs for the big ones.
- **Sizes.** Most removed pythons are 2 to 3.5 m. Females over 5 m are rare and prized. The record is over 5.5 m.

#### Is it worth the server load? Yes. Measured, not guessed.

The gators are the model, so I timed them (2026-12-08, main at 6865421; a throwaway Vitest bench running `Room(CITY, { marine: 'gators' })` for 3,000 ticks after 600 warm-up ticks, three runs, in a 4-vCPU cloud container; `marine.step` timed alone, which is where the gators run):

| Case (24 alligators: 21 on Sawgrass, 3 on Mangrove Key) | `marine.step` per tick | vs no alligators |
|---|---|---|
| No alligators, one player at spawn | 0.6 to 1.7 µs | (baseline) |
| Alligators asleep, one player at spawn | 6 to 11 µs | +5 to 9 µs (about 0.3 µs per sleeping gator, all of it the `awake()` distance loop) |
| One player over the island (every nearby gator awake, basking and floating) | 22 to 30 µs | +20 to 28 µs (about 1 µs per awake gator) |
| One player wading at a hole (stalked, bitten, rolled) | 12 to 19 µs | +11 to 18 µs |
| Six players wading at the same hole | 18 to 33 µs | +17 to 31 µs |

What that means against the budgets:
- **Tick:** the server tick gate (`pnpm perf:server`) is a 2 ms mean. All 24 gators, fully awake, cost about 1 % of it. Eight pythons cost about a third of the gators: about **2 to 3 µs asleep and 6 to 10 µs awake, 0.1 to 0.5 % of the gate.** Render Starter's 0.5 CPU is a time quota, not a slower core, and the live server has peaked at 0.09 CPU, so CPU isn't the limit.
- **Memory**, the real limit on Starter (340 to 400 MB of 512 MB under load, see the load test): eight more `Animal` records are a few kilobytes. Nothing measurable.
- **Bandwidth:** each animal in the snapshot is 17 bytes (`MARINE_BYTES`). Pythons are sent only within 35 m (below), so one or two at a time: under 0.5 KB/s per player on the island at 15 Hz.
- **Sleeping cost can be zero.** The gators' sleep check is a distance loop per gator per player. The pythons check once per tick whether any player is inside the island's box plus 150 m and skip all of them if not.

**The real cost is on the client, not the server:** a skinned or spine-deformed snake mesh, its textures, and a draw call or two per visible python. That's handled by loading by range (below) and drawing them only up close, so nothing at spawn changes.

**Options weighed:**
- *Client-only snakes* (like the moray eels and octopus): no server cost at all, but every player would see different snakes, and they can't be shot, grabbed or paid for consistently. That kills the hunt, so no.
- *Server-authoritative, always stepped:* simple, still cheap (about 8 µs), but wasteful when nobody is there.
- **Recommended: server-authoritative on the existing sea-life path, asleep unless someone is within 150 m, and sent only within 35 m.** Pythons ride the marine snapshot section like the gators (same shots, death, carcass and respawn), so there's no new message type and only a small protocol bump for the new species and phases.

#### Numbers

- **Count:** 8 per room by default (`pythons` in the room's marine counts, 0 in tests unless asked), sized from the room's options, never a global. Zombie rooms keep them (zombies ignore them).
- **Size:** 2.0 to 5.6 m from the id (`marineScale`-style hash, skewed: about 70 % between 2 and 3.5 m, about 1 in 12 over 4.5 m). Health 60 for a 2 m snake, scaling to about 160 for a 5.5 m one.
- **Hiding spots:** about 40 fixed spots in `shared/world/glade-pythons.ts`, so the server and client agree without sending them: hammock edges, the mound's foot, the boardwalk's margins, cypress dome rims, bank cells near gator holes (reusing `bankNear`), the smuggler's camp's shoreline and the trail edges. Each python holds one spot. When one is caught or killed, it comes back after 8 to 12 minutes at a different spot picked by the room's seeded RNG, so players can't memorise them.
- **Wake range:** 150 m. **Send range:** 35 m while hidden; 80 m while basking in the open or swimming (you can spot one crossing a creek from an airboat).

#### Behaviour (server, `server/src/pythons.ts`, stepped by Marine like `gators.ts`)

Phases are new `MarinePhase` values: Hide, Bask, Crawl, Swim, Flee, Defend, Constrict, then the shared Dead.

1. **Hide (most of the time):** coiled or half-stretched in the grass at its spot. It doesn't move, and it's only sent to clients within 35 m. On the client it's half sunk into the grass, so you see it only when you're close and looking.
2. **Bask:** for a while every in-game morning-ish stretch (by tick, from its id), it lies stretched out on the nearest bank or trail edge in the open. That's the classic way hunters find them, and the best chance to spot one from an airboat or the boardwalk.
3. **Crawl / Swim:** every few minutes it moves to a nearby spot (within 30 m): a slow rectilinear crawl on land (0.35 m/s) and lateral undulation across water (0.6 m/s, head up).
4. **Flee:** anyone on foot within 4 m who isn't crouched (2 m if crouched), or anything louder (a gunshot within 20 m, an airboat within 10 m), sends it away from them into water or thicker grass at about 1 m/s, which is slower than a walk. You can always catch one; the challenge is finding it.
5. **Defend:** cornered (it can't get further away) or with someone close in front of its head for 2 s, it rears into an S-coil and strikes once every 1.5 to 3 s at anyone within 1.5 m in front: 10 damage (12 for the big ones), a small wound and no venom. It never chases. Once you back off past 3 m it calms down and flees.
6. **Constrict (only snakes 4 m and up):** if a grab fails (below), it wraps the player. That's 5 damage a second, the player is held (no walking or shooting), and mashing Use breaks free in about 3 s (faster at full health). A second player who grabs it frees the first at once. A dead player is let go. Small pythons never constrict.

Never: a python never starts a fight with someone walking past, never ambushes from the water, and never attacks NPCs or dogs (a follow-up could let a big one take a wading bird).

#### Catching one (the main action)

- **Grab:** walk up, crouched for a better chance, and press Use (`pressHint` on keyboard; ENTER on a phone) within 1.6 m. From behind or beside it, the grab always gets the head. From in front of a Defend snake, it's a 50/50: win and you've got it; lose and it bites (or constricts, if it's a big one).
- **Bag it:** once held, hold Use for 2 s (3 s for 4 m and up) while it writhes. That's on a phone too: hold ENTER. On release before the end it slips free and flees. A second player in reach halves the time.
- **Pay:** instant on the catch, like the heists (no drop-off). Paid through the wallet's `give` with reason "Python bounty", with a toast giving the length ("Burmese python, 3.8 m: $700"). The schedule follows the real one (SFWMD: $50 up to 4 ft, $25 for every foot over 4), scaled ×4 to the game's economy (player bounties start at $1,000; the camp stash is $2,500): **$200 up to 1.2 m, plus $100 per 30 cm over.** A 2.5 m snake pays about $630; a 5 m snake about $1,450.
- **Shooting** kills it but pays half, in a "Python bounty (shot)" toast. Real removal programs require humane killing and restrict guns, so the grab is the way to make full money. Explosives leave nothing to measure and pay nothing.
- **Session board:** the longest python caught in the room this session gets a line in the bounty notices ("Longest python today: 4.9 m, by <name>"). It's an event message, never text in the snapshot.
- **Not the player-bounty system.** The existing `Bounties` class (`server/src/bounties.ts`) is player-kill streaks. Pythons only share its wallet hook and notice style; they don't touch the board.

#### Controls

No new keys. Grab, bag and break-free all use Use (`KeyE` / phone ENTER), through `input-hints.ts`. Crouch (C) is the existing control. Add the actions to `controls-data.ts` under the existing Use row's description, and `controls.test.ts` keeps it honest.

#### Look and animation (realistic, not cartoon)

- **Source first.** Candidates checked on Sketchfab (2026-12-08), licence to be confirmed on download and recorded in `CREDITS.md`:
  - "Black Mamba – Rigged Snake, 6 Science Anims" by animalanimator (CC BY, about 35k triangles, rigged, six reference clips). The best rigged base and clip reference, thickened into a python's body.
  - "Ultra-Realistic 3D Snake Model" by smirnovv.leon.mrbro (CC BY, about 150k triangles, not rigged). A detailed head and scales to decimate.
  - "Python molurus bivittatus" by paigewbreault (CC BY, a 5M-triangle scan of the real species). The source for a baked Burmese pattern and normal map.
  - The only rigged, animated pythons found are paid (CGTrader, TurboSquid) or Fab/Unreal-only, which our rules don't allow.
- **The slither is a spine, not clips.** The body has to follow the ground, coil and wrap a player, which keyframed clips can't do. The mesh is modelled straight; the server's position and heading drive the head, and the client keeps a trail of the head's last positions (about 32 points along the body's length). A vertex shader bends each vertex onto that trail by its distance from the snout. This is exactly how real lateral undulation works: every part of the body passes through where the head was. Rectilinear crawl adds a belly ripple running backwards. Coiling (Hide, Defend) lays the spine on a spiral; Constrict lays it on a helix round the player's torso. One shader, no bones, no mixer.
- **Material:** a matte, slightly satin scale (watch for metalness packed into MR maps, as with the gator scan), the Burmese tan with dark brown blotches, and a wet darkening when it has just been in water. Lambert on Low.
- **Sound:** a hiss on Defend, a body slide in grass and a splash entering water, from CC0 sources (the LAION Freesound mirror works from cloud threads).

#### Performance and streaming (no budget is raised)

- **Download:** the python model (target 6 to 10k triangles, 1k KTX2 albedo plus normal) loads by range with the rest of the glade, at about 900 m. The Medium first download is unchanged.
- **Draws:** a python is drawn only within its send range, at most a few at once, one draw each (instanced if two or more share a view). Nothing at the perf spawn or the Low sea/air positions changes.
- **Server:** as measured above. The `room.test` 16-player tick and the server gate must stay where they are; a unit test checks the pythons aren't stepped with nobody within 150 m.

#### Test plan

- **Unit (Vitest):** pythons sleep with nobody near (state byte-identical over 5 s); every spot is on ground a python can be; Hide/Bask/Crawl/Swim keep to the island; an upright walker at 3 m makes it flee and a crouched one at 3 m doesn't; it never attacks someone who isn't close in front of it; a failed grab on a 4 m+ python constricts and mashing frees the player; a small one never constricts; the bounty by length (table test) and half pay for shot snakes; respawn picks a different spot; zero pythons with the option off; a codec round-trip for the new species and phases.
- **e2e (`full-ci`, one spec, `MARINE=pythons`):** two clients. One crouches up to a python and bags it; both see it held and then gone, and the catcher's cash rises by the expected amount. The other sees no snapback of the snake or the catcher.
- **Screenshots in the real game** (the quality rule), on Low and Medium: hidden in sawgrass at 10 m, basking on a bank, swimming a creek from an airboat, the S-coil, and a constriction from the third-person camera. Phone shots of the grab and bag prompts.

#### Phases (one PR each)

1. **Server and sim:** species, phases, spots, behaviour, grab/bag/constrict, bounty pay, codec bump, unit tests. Pythons are drawn as a placeholder tube until phase 2.
2. **Model and spine shader:** sourced mesh and pattern bake, the trail-following deformer, coils, wet look, sounds, screenshots.
3. **e2e and polish:** the two-client spec, phone prompts, the session's longest-python line, tuning from a playtest.

Follow-ups, not in this spec: python nests ($200 a nest in the real program; eggs on a hammock in spring), a big python taking a wading bird, and a night hunt with a flashlight once the day-night cycle is back on.

### Isla Larga fixed highway, high bridge and airport interchange (built)

**Planned change (2026-12-09, spec only):** the trumpet interchange, the airport landing and the deck's profile over its first kilometre are to change for Cayo Pilar and a diamond interchange; see "Port the brother's airport, Mudshark Tunnel, Cayo Pilar and Fort Boomer" below.

The owner's brief (2026-12-04): a long fixed highway east from the mainland to a new island, Isla Larga, with a separate exit to an airport island, crossing a cruise-ship channel on a tall bridge. Later features rely on this geography: the Isla Larga city, airport facilities, the Mudshark Tunnel and a drivable cruise ship. Diagram: [`isla-larga-crossing.svg`](isla-larga-crossing.svg) (plan, interchange and road profile, to scale).

**Owner changes to the brief:** the crossing is 0.75 mi (1,207 m) shorter than the first drawing, so Isla Larga moves west by that much. The airport interchange in the first drawing is dropped and redesigned below. The work starts from `main`, not from the earlier local branch.

#### What main has today (and what the brief assumed)

- **No airport island exists on main.** The brief's "existing" airport (x 160..750, z 240..445) came from the earlier local branch. This plan builds it new, as a placeholder: made land, runway, apron road and the drawbridge. It sits past today's south sea wall (z 428).
- **The Cheetah's top speed is 55 m/s (123 mph), not 200 mph,** and there is no boost. The brief's bridge run needs either a faster Cheetah or a run at its real top speed. This is the owner's call; see Open questions.
- **Car ground is one height per (x, z)** (`Physics.carGround`, the bridge deck or the land). A ramp passing under the highway would snap a car up onto the deck. Stacked roads need level-aware ground first (phase 1).
- **Roads are axis-aligned** (`Road.axis` `ns`/`ew`), and traffic lanes come from them (`world/lanes.ts`). Curved ramps need a new road type with its own lanes.
- **Lands are rectangles.** Isla Larga's irregular coast needs polygon lands (ground, seawall/beach edge, seabed shelf, map drawing).
- **Bridges are low bascules** (`shared/bridge.ts`: 2.55 m rise, 18 m opening). The airport drawbridge reuses this unchanged. The highway is a new fixed structure with its own profile.
- **The sea is about 1 km by 1.2 km** (`BAY_BOUNDS` x -536..452, z -810..428), with backdrop islands just outside it (`world/regions.ts`). The east backdrop islands (North Beach, South Beach, Bird Key) sit right across the new corridor.
- **Low draws to 720 m** (`drawDistance` 180 x 4). At 89 m/s that is 8 s of road ahead, so the bridge needs a far proxy that is always drawn.

#### Geometry (x east, z south, metres; water level -0.9)

| Piece | Where and what |
| --- | --- |
| Highway | Street -9 carries on east from avenue 32 through the bayfront promenade to an abutment at x 43, then over water to Isla Larga's west shore at x 4593 (4.55 km), centred on z -9. Dual carriageway: westbound (WB) north, eastbound (EB) south, each 2 x 3.65 m lanes, a 3.0 m outer shoulder and a 1.2 m inner shoulder, with a 1.2 m concrete median. That is 24.2 m wide (z -21.1..3.1), and 27 m on the cable-stayed span, where the median widens to 4 m for the stay anchorages. |
| Mainland transition | Street -9 is one lane each way. EB gains its second lane at x 60 and WB drops its second lane at x 150 ("right lane ends, merge left" signs), all at street level before the climb. |
| Profile | Street level (+0.6) at x 43; 3.0 % to +34.5 at x 1200; 4.5 % to the crest; level crest +84.5 over x 2380..2620; 4.4 % down to +1.5 at x 4593. Vertical curves of at least 8 km radius at every grade change (under 0.1 g at 89 m/s), so there are no humps at speed. 4.5 % matches real high bridges (the Sunshine Skyway climbs at 4 %, the Gerald Desmond at 5 %). |
| Cruise channel | x 2400..2600, open from the north sea wall to the south one. The seabed is held at least 15 m under reserved low water (water level - 1 m), so deeper than -16.9 m, across that strip and 50 m either side. No piers, shoals, wrecks or backdrop land in it. |
| Main span | Cable-stayed, 400 m between pylons at x 2300 and x 2700, with 200 m back spans to anchor piers at x 2100 and x 2900. A single central plane of stays in the median (semi-fan, about 22 stays a side per pylon). The pylons are inverted-Y concrete, about 185 m above the water, about 100 m above the deck. The deck is a 3.5 m deep steel-concrete box girder. Soffit at +81.0 over the whole 200 m channel, which leaves 80.9 m of air over reserved high water (water level + 1 m). |
| Approaches | Precast segmental box girder on single hammerhead piers, at 60 m spans. One 90 m span over the spur underpass (x 640..730) and longer spans over the reef wall (about x 270) so no pier lands on the debris-field dive site. Parapets: 1.1 m concrete barrier with a metal rail on top, solid to cars and people. |
| Airport island (new placeholder) | Made land x 160..750, z 240..445 (rectangular, as an airport platform is), with its own seawall and shelf (it sits past today's drop-off). Runway 09/27 runs east-west: 520 x 45 m on z 342. One apron, a ring road from the drawbridge, and one placeholder terminal block. The detailed airport is a later feature. |
| Isla Larga | The drawing's irregular coast moved 1,207 m west: about x 4588..4843, z -166..154, as a polygon land with seawall stretches and two beaches. The highway lands at x 4593 and carries on as a 2+2 boulevard into a first grid of 3 east-west streets and 2 north-south avenues, with placeholder blocks. The full city is a later feature. |
| Sea bounds | `BAY_BOUNDS` grows to x -536..5250, z -810..520. The east backdrop islands move beyond x 5300 (and some small keys go north and south of the corridor so 4.5 km of sea isn't empty). The channel's north and south mouths stay open to the backdrop sea. |

**Reference vessel check:** 362 m long, 66 m wide, 72 m air draft, 12 m draught. That leaves 67 m of beam margin each side in the 200 m channel, 8.9 m of air and 3 m under the keel at the worst tide. A Vitest test sweeps that box north to south through the channel against every collider and the seabed.

**Floating-point precision at 4.8 km is not a real risk.** float32 resolves 0.5 mm there, positions are float32 on the wire, and bridge meshes are built in cell-local coordinates. Nothing needs re-centring.

**Airport facilities (built, #854 item 10):** `shared/world/airport.ts` holds the terminal, control tower and three hangars (bespoke footprints of kind `airport`, last in `CITY.buildings`), the jet bridge, canopy, fence, floodlight masts, windsock, car parks and what stands parked (an ATR 72, two business jets, three Cessna 172s, tugs, baggage carts, a refueller, airstairs, cars) with the solids the server collides (`airportStatics`). `client/airport-view.ts` draws it merged per material, with the airfield's paint and emissive lights; its models download only within `AIRPORT_MODEL_RANGE` (200 m) of the island, code-built stand-ins show the aircraft until then, and Low draws it from past 150 m as one flat mesh beside the lamps.

#### Airport interchange: a trumpet (diagram panel B)

The airport is a single spur off the highway, so the textbook answer is a trumpet. It serves all four movements with free-flowing ramps and only merges and diverges, never a crossing at road level. It also uses what the high highway gives us for free: the spur passes straight under it.

- **Spur:** a 2+2 low viaduct on x 680 (southbound on x 675, northbound on x 689). It runs from a small landing pad (x 655..705, z 122..150) north under the highway at +6 m. The highway is at +17 there, which leaves 8.5 m clear under the deck.
- **The drawbridge** is a standard bascule (`shared/bridge.ts`) on x 680, from the pad (z 150) to the island (z 240), 90 m long like the causeway. It opens on the room's bridge schedule; its gates stop cars and traffic.
- **EB → airport:** a right exit off EB at x 380 (+10). It curves right (135 m radius, 40 mph advisory), drops to +4 and merges into the southbound spur from the right just before the pad.
- **Airport → EB:** northbound spur traffic bears right (100 m radius) onto an on-ramp alongside EB. It climbs 4.6 % and merges at x 1250 (+36) on a 250 m acceleration lane.
- **WB → airport (the loop):** a right exit off WB at x 800. The entry flies over the spur (+17 over +6), then a 60 m loop (25 mph advisory) turns 270 degrees down to the southbound spur north of the highway. It passes under the highway with the spur (lower crossing 1).
- **Airport → WB (outer connector):** the northbound spur passes under the highway (lower crossing 2). It splits north of it, sweeps round outside the loop (80..90 m radius, 35 mph) and merges onto WB from the right at x 380 (+10).
- **Footprint:** x 330..1310, z -205..150, clear of the casino pocket rooms (x <= 112) and the debris field (x <= 362).

#### Driving

- **Bridge run:** at 89.4 m/s, 15 s is 1.34 km. Flat-out driving works from x 1300 to x 4593 (3.3 km, 37 s) in either direction, so the run fits entirely on the high bridge, not just the crossing. Starting from the mainland or from Isla Larga's first street, the Cheetah reaches top speed about 1.1 km out (it has no aerodynamic drag today; power does the limiting). Grades get a small gravity pull along the road, like beaches already have, so the climb and descent feel right. The pull doesn't stop the top speed being held.
- **At 89 m/s a car moves 3 m per tick,** so barrier and pier contacts use swept tests (the car's box cast along its move), not overlap checks. Otherwise it would tunnel through a 0.4 m parapet.
- **Signs (code-built canvas textures, MUTCD style, mph):** "SPEED LIMIT 65" on the highway; "EXIT 1 Airport 1/2 MILE" and "EXIT 1 Airport" overhead gantries both ways; ramp advisories 40, 35 and 25 mph; "Isla Larga" and "Mainland / Downtown" guide signs; "CRUISE CHANNEL" markers on the main-span fenders; and "DRAWBRIDGE: STOP WHEN FLASHING" on the spur.

#### Traffic

- **New road type, a `Viaduct`:** a centreline polyline with a height profile, a width and lane offsets. Highway, ramps and spur are all viaducts. `lanes.ts` gains polyline lanes with merge and diverge nodes, so the existing routing (Dijkstra on routable lanes) covers every movement.
- **Merges:** traffic on a ramp yields to the nearest mainline car within a time gap and uses the full acceleration lane.
- **Speeds:** highway traffic cruises at 29 m/s (65 mph) with per-driver pace. Ramps run at their advisory speed (`turnSpeed()` from each curve's radius).
- **Server cost:** total traffic stays capped at `TRAFFIC_MAX`. Highway cars only live within 450 m of a player and are recycled beyond 650 m out of sight, so 4.55 km of lanes doesn't multiply the car count or the tick.
- **Police:** pursuit routing uses the same lane graph, so chases follow players across.

#### Rendering, streaming and performance

- **Code-built geometry, no new downloads.** The bridge, ramps and islands are built in code from the shared profile, using the existing concrete, asphalt and steel material sets. Medium first download stays at about 14.35 MB (15 MB budget); only code grows (about 50 KB).
- **Three detail levels in 300 m cells along the crossing:**
  - *Near* (Low 250 m, Medium 400 m, High 600 m): full barriers, lane markings, lamp heads, signs and stay cables.
  - *Mid* (to 1.5 km): girder, piers, pylons and stays as flat ribbons, no lamps or markings.
  - *Far proxy:* about 4k triangles for the whole crossing and both islands. It is drawn in the skyline's squeezed far layer (`skyline.ts`), so it never pops out past the far plane.
  - Cells ahead of a fast car are fetched by speed x 6 s, with hysteresis so nothing flickers at a boundary.
- **Low budgets hold without raising them.** Spawn is 60 m from the abutment, so the near highway adds to the Low spawn triangle count (about 719k of 800k now). Target: under 25k triangles and under 6 draws added at spawn, with a matching cut if the draw report goes past 270. New perf positions: bridge crest, airport exit, Isla Larga arrival.
- **No new scene lights.** Lamp heads are emissive, light pools on the road are baked into a decal, and aviation red lights on the pylon tops are emissive sprites blinking from shader time. `__game.lightKeyChanges` stays 0. Each merged mesh uses position, normal and uv (3 vertex buffers, under WebGPU's 8). Piers and lamp heads are instanced.
- **Server: the extra cost is small.** The deck is an analytic profile (carGround), not a mesh. Colliders are a few hundred cuboids (barriers per segment, piers, pylons). Memory goes up by under 2 MB. The real server risks are systems that scale with sea area once the bounds grow 5x: seabed outcrops, smuggling drops, sea life, sharks and police boats. Each gets a density cap or proximity spawning, measured with `pnpm perf:server` before and after. Render Starter's memory (about 340..400 MB in use at 3 players) is the limit to watch.
- **Map:** the minimap and full map already pan and zoom. The baked map canvas has to cap its resolution, since a 5.8 km world baked at today's scale would be about 25x the pixels. New map features: highway, ramps, airport, Isla Larga, a dashed channel band labelled "Cruise channel", and POIs for the airport and Isla Larga.

#### Test plan

- **Vitest (shared):**
  - Profile: grade at most 4.6 %, vertical curves under 0.1 g at 89 m/s, crest at least +84, soffit 80 m over reserved high water across x 2400..2600.
  - Channel: depth at least 15 m at reserved low water along the whole strip, connected to both sea walls.
  - Reference-vessel sweep with no hits.
  - No pier inside the channel or on dive sites.
  - Lane graph: all four airport movements and both mainline directions are routable; no two lanes of different roads cross in plan within 5 m of the same height.
- **Vitest (shared and server sim):**
  - Cheetah runs EB and WB from a standing start off the bridge, holding top speed for 15 s entirely on the bridge.
  - An autopilot drives each airport movement: no height step over 0.3 m, no barrier hit, no wrong-level ground under the highway.
  - A car on the spur under the highway stays at spur level.
  - Traffic completes each movement; the raised drawbridge stops traffic at the gates.
  - Server tick and memory with the bigger sea.
- **e2e (label `full-ci`; this changes prediction):** two clients, one drives the bridge at top speed; the other sees it smooth, with no snapbacks over 150 ms latency.
- **Perf:** Low and Medium at spawn within budget; the new crest, airport exit and arrival positions; a scripted 89 m/s camera run over the bridge with no missing near cell ahead of the car.
- **Screenshots (the quality rule), Low and Medium, day and night:** mainland approach, airport exit, central ship passage from the water, bridge deck at the crest, Isla Larga arrival, and the map.

#### Phases (one PR each)

1. **Engine groundwork (built):** level-aware ground for cars (`carGround(x, z, ref)` picks the highest road at most `LEVEL_STEP` over the wheels; boxes remember their level), the `Viaduct` road type (`shared/viaduct.ts`: plan paths, vertical profiles, a segment grid index, deck and barrier colliders) with grade pull and drawn tilt. No visible change. Polygon lands moved to phase 2 and viaduct lanes to phases 3 and 4, where they're first used.
2. **Geography (built):** polygon lands (`Land.outline`, kind `isle`: a beach all round, a heightfield collider), `BAY_BOUNDS` to x 5165 and z 520 (`BACKDROP_BAY` keeps the old frame for the far regions and the sea content, so reefs, wrecks and smuggling drops don't spread over 4.5 km), North and South Beach carried east past Isla Larga, the channel depth test, the airport island with its drawbridge land, runway, taxiways and apron, and Isla Larga's coast and first grid. Isla is beach all round for now (no seawall stretches). The map bakes the city and each natural island as separate images. The sky dome now follows the camera (it was black at Isla).
3. **The highway and high bridge (built):** `shared/world/isla-highway.ts` (2+2 lanes of 3.65 m on two viaduct carriageways at z -2.65 and -15.35, 1.2 m median; vertical profile from +0.02 at the seawall mouth x 43 to a crest of +85 over the channel and down to Isla at x 4627, grades 4.5 % and 4.4 %, crest radius 8200 m; deck and barrier colliders; barrier gaps past x 4655 where it meets the boulevard). Highway lanes (`Road.laneOffset`, `speed` 29 m/s) are joined only at their ends, and city drivers don't turn onto them; up to 6 highway cars of their own spawn 350 to 550 m from a player and leave past 700 m. Cheetah top speed 89.4 m/s (200 mph) with crash damage easing past 55 m/s; it holds top speed over the bridge both ways (test). Patrol boats don't spawn on the far side of the low deck. Client `highway-view.ts`: 600 m cells drawn in full near the camera (Low 300 m, Medium 450, High 650; road, structure, signs: 3 draws; the deck's stations follow the profile, one segment per straight grade, so about 1.5k triangles a cell) and one squeezed far proxy (about 1.7k triangles) for the rest, cut out where the cells draw and hazed like the skyline. The skyline's far sea is now tone mapped like everything else (it went grey through Medium's post pass, seen from the bridge). Every cell is drawn for the first frames so all of it is on the GPU from the start (no first-use growth in the soak). Low's matching cut: street bins, meters and hydrants draw a lighter LOD (about a third of their triangles). The promenade cruiser moved to the south seawall beside the other one (the low approach closed the water ahead of her bow), and each isle's ground heightfield is built once per process, not per room.
4. **The airport trumpet (built):** `shared/world/airport-interchange.ts`: four one-lane ramps on viaducts (7.5 m slip roads, 1.8 m girders), westbound off past the loop (r 60 m) down to the spur's southbound carriageway at x 675, eastbound off straight down to it, and the northbound carriageway at x 689 up to an outer connector (r 74 and 80 m) onto both carriageways. Diverges and merges are free-flowing nodes on the highway (`Road.nodes`, barrier gaps over each join), and the ramps' lanes are chains of short straights with the speed their curve allows (`sqrt(3 R)`, 25 m/s at most, braked for in time). Deviations from the spec: the spur is two one-lane carriageways rather than 2+2, and the eastbound on-ramp climbs at 5.8 % to make the merge before the main span. On the island a short forecourt road and the apron road's east end close a loop (one signalled T) so traffic can turn back; the island's roads carry only the highway's traffic. Gantry signs for Exit 1 (airport, right lane) at x 170 eastbound and x 1040 westbound. Client `ramp-geometry.ts` sweeps road, girder, barriers (honouring the gaps) and columns (never through a road below); the ramps draw in 300 m cells of their own, so on Low they stay in the far proxy until the camera nears them. The far sea apron no longer writes depth (its bowed cells hid the loop from altitude). On Low the spawn view stays about 10k triangles under what main drew before the crossing (with phase 3's street furniture LOD).

   **Junctions rebuilt (exit-ramps pass, 2026-12-05).** The first ramps met the highway as slabs laid beside it with a gap in the parapet. Every diverge and merge is now built like a modern parallel-type junction (`RampJunction` in `airport-interchange.ts`): a 75 m reverse-curve taper starts at the carriageway's edge (`TIP_OFFSET`), an auxiliary lane runs beside the through lane (`AUX_OFFSET`, deck overlapping the outer shoulder, ramp height equal to the highway's from tip to nose), the painted gore starts where the lanes part, and the physical nose is where the two decks' barriers meet back to back. The highway's road strip is cut at the through edge between tip and nose so the decks don't z-fight, and the lines are painted in the road shader: dotted lane line along the aux lane, solid edge line and white channelizing line through the gore with 45 degree chevrons, yellow left edge past the nose. Exit noses get a code-built telescoping crash cushion (thrie-beam bays, yellow/black chevron nose, `CUSHION`), entry noses and the landing merge get a bullnose; `noseColliders()` gives both collision. Each ramp's vertical curve starts exactly at the nose (no kink, max grade 5.8 %). Ramps carry 10 m davit lamps every 46 m (instanced lens + pool decals, no real lights), and the sign set is generated: advance AIRPORT gantries, an EXIT ONLY gantry over the aux lane with the through destination beside it, a gore EXIT sign on the nose and an EXIT 25 MPH advisory. Ramp points stay at x 300 or more so nothing new lands in the Low spawn view.
5. **Map, night look and perf pass (built):** the map's route graph takes the highway and the ramps (`RoadLink` polylines joined to the nearest road, `mapRoadGraph` in `shared/world/map.ts`), so waypoints route over the high bridge to Isla Larga and up Exit 1 and over the drawbridge to the airport (test). The minimap and full map draw the viaduct decks over the baked tiles, the full map marks the cruise channel, and there are Airport and Isla Larga markers. At night (`HighwayView.setNight`) the median lamps' lenses glow, each throws a warm pool on its carriageway (additive, tilted to the grade), the signs glow faintly, and the pylons carry red aviation lights (steady where the legs join, the tops flashing), squeezed past the far plane and grown with distance so they read from across the bay. All of it is hidden by day, so it costs no draws then; at night it adds 3 draws and about 700 triangles on Low (Low world 591k at 21:00 against main's 602k). The ramps are unlit for now.
6. **Look pass (built, after the owner's screenshot of 2026-12-05):** the parapets' road faces had been wound inside out, so from the road only their tops showed, as thin lines over the water, and the girder's soffits faced up; every closed section is now swept with its faces turned out of the solid (`ring` in `highway-view.ts`, test). Lines are painted in the road's shader from the plan, so they cost no geometry or draws: a yellow edge line by the median, dashed white lane lines (3 m in 12 m), a white edge line that turns to a wide dotted line where a ramp runs alongside, darker wheel paths and lighter shoulders; the ramps get yellow and white edge lines where they have barriers. The 1.2 m median is closed over by one double-faced barrier (a cap across the gap and a closure under it), and the median barriers' colliders reach across the gap (`Viaduct.backing`), so nobody standing on it drops through. The median lamps stand on it, and the stays anchor on it in steel anchor boxes. The outer parapets carry a steel rail on posts every 2.5 m (Medium and High; a continuous upstand on Low), the ramps' barriers are F-shape on Medium and High, and the structure takes tints through vertex colours (galvanised poles and gantries, dark lamp heads, white stay sheaths). Off the seawall, solid abutment walls run down into the sea to the first pier at x 100, so the low deck doesn't read as a slab skimming the water. Low's first cell grows by about 170 triangles; its ramps are unchanged.


#### Open questions for the owner

1. **Cheetah top speed.** The brief says 200 mph (89.4 m/s), but it's 123 mph today. Recommended: raise it to 200 mph, with power to match, so the bridge run means what the brief says. City handling below 120 mph is unchanged, police stay well below it, and the swept collisions above cover the new speed.
2. **Isla Larga's position.** This plan reads "shorten by 0.75 mi" as moving the island west to x 4593 and keeping the channel near the middle (x 2400..2600).

### Tropical islands: Palm Cay, Mangrove Key, Turtle Rocks (building)

Three small playable keys north of the Isla Larga highway and west of the cruise channel, reached by boat. West to east:

- **Palm Cay** (x 925 to 1368): a limestone crescent with a sheltered west cove, ironshore round its outer side and a 532 m loop walk. Under its east end lie the Sunbreak Caves (below). A hardwood hammock (about 290 trees with trunk colliders, `shared/world/palm-cay-hammock.ts`) stands in patches over its high ground among the scrub. Its beaches have a wet swash band, a lapping foam line and a sargassum wrack line (`client/palm-cay-ground.ts`). A spur off the loop runs north through the hammock to four tide pools in the north horn's ironshore. Turtle-grass meadows darken the bank round all three keys. Its cove is a white-sand flat about 2 m down (`cay-bank.ts` CAY_FLATS), so it reads turquoise and the jetty stands in shallow water, with a scatter of coral heads in it; off the north horn, below the tide pools, a spur-and-groove snorkel reef grows on its own flat, and rubble from the ironshore lies on the sand at its foot (`shared/world/palm-cay-shallows.ts`, drawn with Turtle Rocks' scanned stones). Close to the camera the scrub thickets swap their baked cards for per-stem sprig cards (`cays/scrub-near`).
- **Mangrove Key** (x 1598 to 1848): a teardrop with a sand landing in the south-west, two flooded inlets on its east side, a mangrove fringe, a dry ridge, a 347 m loop to a north-facing overlook and a wading spur into the inlet. Polish pass (`shared/world/mangrove-key.ts`, `client/mangrove-key-view.ts`): the east creek is a boat-deep channel (about 2.3 m at its mouth, 1.5 m halfway in) and the west inlet a knee-deep wade (0.5 m or less where the trail crosses it). About 590 red mangroves stand on their prop roots in two or three seeded rows along every non-beach shore, in water no deeper than 0.75 m, clear of the trails, the landing and the creek's middle, and smaller near the overlook so its view stays open; clumps also cover the low mud between the inlets. The tree is Minambiente_Col's CC BY "red-mangrove-tree" (Sketchfab), built by `tools/assets/src/make-red-mangrove.ts`: its modelled trunk, prop roots and branches simplified to about 8,700 triangles, and its real leaves baked (in headless three, `red-mangrove-bake.html`) onto 96 leaf-cluster cards facing out of the crown (a billboard cloud, about 200 triangles), plus three crossed cards and a top card of the whole tree for distance. Re-run that script to change the tree; it is reusable for the sawgrass island. Each has a movement-only cylinder collider round its root core, so boats, swimmers and walkers stop at the trunks but slip between trees. Drawing: bark LOD0 and the crown cards near, bark LOD1 and the crown cards in the middle distance, the far cards past that (Low 14/34 m, Medium 22/44 m, High 40/90 m), each tree drawn 1.22x wider and 0.86x as tall as the model so fringe crowns run together. The seabed under the fringe is dark peat with leaf litter. A timber overlook (deck at about 5.3 m, a ten-step stair from the south, railed) stands at x 1768, z -350 on the `mangrove-overlook` spur; the `mangrove-wade` spur crosses the inlet between white-topped posts every 4 m with a sign at its head, and `mangrove-wade-return` comes back over the dry neck. These shared pieces are reusable for the planned sawgrass island.
- **Turtle Rocks** (x 2078 to 2197): two rocky lobes joined by a dry saddle, a lee beach in the south-west, tide pools on the east lobe, a 149 m circuit and a snorkel flat 2.5 to 4 m down off the north-west.

Rules every key keeps (tests in `shared/world/cays.test.ts`): no ground above 4.2 m; 120 m or more of open water between neighbours' shallows; 90 m or more from the highway deck and the airport interchange; 75 m or more from the channel's edge, which keeps its 200 m width, 80 m clearance and 15 m depth. Each has a piled timber jetty with at least 1.5 m of water at its head and room to turn a boat, a sandy way ashore and walking routes that a walker follows both ways with no climb over 18 degrees.

The open sea out here is about 59 m deep, so the keys stand on a sandy bank about 9 m down (`shared/world/cay-bank.ts`) that falls away well short of the channel. Each key is a land with an outline and a `relief` (its height function); the physics heightfield, `seabedY`, `carGround` and the client's ground all read that one relief. The client (`client/cays-view.ts`) builds a key's full ground a few rows per frame as the camera nears and draws a coarse proxy squeezed past the far plane otherwise. The map draws the outlines, the trails (dashed) and a place for each key, landing and lookout.

Plan: PR A (built): geography, bank, terrain, colliders, map, shore foam. PR B (built): flora in `client/cays-flora.ts` (scrub thickets as alpha-tested cards baked from Poly Haven's CC0 Shrub 02 by `tools/assets/src/make-cay-scrub.ts`, coconut palms reusing the street palm and its far/distant versions with per-palm LOD, red mangroves on instanced procedural prop roots, since replaced by the sourced model on Mangrove Key), landing marks in `client/cays-landing.ts` (red triangle right and green square left coming in, a name sign, the marina lifebuoy), tide pools on bare rock shelves with still water, and the Turtle Rocks snorkel reef (`snorkel` reef site: no hammerheads, eels, octopus, rays or critters there). All flora is drawn only: no colliders. Low at the keys: at most about 362k triangles and 76 draws. PR C (built): the Sunbreak Caves and their cache (below). Then a two-player e2e of the boat-and-foot trip and Low/Medium perf checks at the keys, and a polish pass per key.

Turtle Rocks polish (built): the key is bare weathered ironshore (`barren` on its CayDef: Poly Haven's CC0 Coral Ground 02 at three blended scales in `client/turtle-ground.ts`, small karst knobs in the height field, a grey grit path instead of sand). `shared/world/turtle-rocks.ts` places scanned limestone rocks (four models in `assets/models/cays/rock-*`, Sketchfab CC BY and Poly Haven CC0, drawn instanced by `client/cays-stones.ts` and graded grey in the shader): outcrops along the rocky coast, loose boulders inland, small stones round each tide pool, and the reef's spurs. Stones standing more than 0.45 m get a static cuboid collider, so walkers, swimmers and boats stop on them. The tide pools are ragged sheets with a Fresnel sky reflection and wet rims, not flat discs. The snorkel reef is spur-and-groove (`spurs` on its ReefSite: five rock spurs running in toward the shore, crowned with elkhorn and big heads, sand grooves leading a swimmer back to land). Its palms are six hand-placed, wind-bent ones (CayDef `palms`) with trunk colliders; scrub on barren keys is squatter and sparser. Shared-system touches: an optional `barren`/`palms` on CayDef, `spurs` on ReefSite, and the palm and stone colliders in `shared/physics.ts`. Still open: the camera can end up inside a thicket.

Scrub drag (built): the thickets are planned in `shared/world/cay-scrub.ts` (the scrub half of the old client plan, with the ground cover `coverAt`), so the server knows each one, and `cayScrubDrag` slows a walker pushing through one: down to half speed at its heart, easing back to full at the edge of a footprint 80% of its drawn radius (from the scrub-cards model's size times the thicket's scale), only while the feet are below its top (a jump or the jetpack clears it). It multiplies the walk's speed in `sim.ts` next to the sawgrass drag, so prediction agrees. Per key it looks thickets up on a 4 m grid built once per process (`prepareCayScrub` in the server's `main.ts`, about half a second); a call costs about 60 ns. Medium and High draw the whole plan; Low draws a checkerboard half of its scan cells, each 1.2 times the size (the other half still slows walkers on Low: the server knows nothing of tiers).

#### Sunbreak Caves (Palm Cay)

A limestone labyrinth under Palm Cay's east half (`shared/world/sunbreak.ts`), walked and waded, over a flooded level of big caverns that's dived. The owner asked for it to be a big maze first, detail later (2026-12-05). Two parts share one plan:

- **The front** (hand-made, inside `SUNBREAK_FRONT`): the sea entrance in a notch on the north shore (`mouth`), the grotto, the skylit chamber, and the two ramps by the loop trail (`aTop`, `bTop`). Its sourced props (`sunbreak-props.ts`) stay here.
- **The maze** (`layoutMaze`, generated once from a fixed seed and memoized as a lookup table): a jittered 8 m grid over x 1150..1364, z -464..-170, carved by a growing-tree walk plus about 10% extra links for loops. Chambers (r 3.6 to 4.6 m) sit at farthest-point picks, dead ends widen into alcoves, and floors follow the key's top: dry where the rock is thick enough, down to shin- or knee-deep wading (`SUNBREAK_FLOOR_LOW` = sea level - 0.8) where the key is low. A headroom pass keeps at least 2.2 m under every roof, and a relax pass keeps slopes walkable. Ramp entrances come up at the maze's edge (at least 38 m apart), skylights open over some chambers, and the cache sits in the dead end farthest by path from every way in (`sunbreakCache()`). About 290 nodes, 30 dead ends, 8 chambers and 8 ways in (`__game.sunbreakMaze()` in the client; `sunbreak.test.ts` checks the counts, headroom, connectivity and a physics walk from the sea notch to the cache and out a ramp).
- **Limits.** The key is only 1 to 3 m above the sea, so the rock is thin: rooms are about 3 m high and roughly half the galleries are wading depth. The big caverns are below, in the flooded level.
- **The flooded level** (`shared/world/sunbreak-flood.ts`, the owner's pick, 2026-12-05): scuba passages 3 to 27 m under the sea's level, the same shape of 3D graph SDF as the Blackwater Caves (capsule tunnels, flat-floored ellipsoid "lobes" for caverns, smooth-min union, noise). Generated once from a fixed seed: 5 caverns (up to about 30 m across and 15 m high) at farthest-point picks, joined by a spanning tree plus 2 loops of jittered tunnels (r 1.7 to 2.6 m), 7 dead-end side passages, and 2 air pockets (domes in two caverns, where a diver surfaces and the tank refills). 4 **sumps** drop from blind alcoves in the dry maze: the gallery's floor funnels down (`sunbreakSumpDip`, folded into the plan's floor as `dip`) into a vertical shaft, then a tunnel to the nearest node. The dry maze's mesh is the dry stone with the flood's bore cut out of it (`withFlood`), so one mesh holds both levels; tiles under the flood only sample where the flood's walls are (a coarse bore grid, blended, and skipping ahead where far from any wall).
  - Physics: the same lazy tiles (nearest first; only those within 3 m are built at once, one more per call). `caveFloorY`/`caveCeilingY` cast rays at the flood's tiles; `slopeAt`/`floorAt` ignore the dry floor down in the flood. Swimming (`swim.ts`) treats the flood like the Blackwater Caves: no surfacing through rock, pockets, carry-to-air for an out-of-breath free diver (`sunbreakFloodCarry`, a precomputed path to the nearest air), and walking into a sump's funnel turns into a swim. Falling into a sump splashes down (`fall.ts`).
  - Client: the flooded rock is its own tile mesh without shadows, shown only with the camera under the sea's level or within 9 m of a sump (so the dry level never pays for it). Underwater it's black but for the dive lights, which come on by `sunbreakFloodDark` (fading in over a sump's top few metres); the water is clear (fog 0.05, a cenote's still, filtered water). The camera uses the cave zoom and no seabed clamp there.
  - Low measured 496k total in a cavern (cave 113k), 584k surfacing in a pocket and 540k at a sump alcove in the dry maze (cave 92k).
  - Divers swimming at a sump's top or in a pool keep the head torch. The pools are lit like the floor round them (rough, by the same per-vertex `sky`), since a diffuse-only material went black in the cave.

How it's made, for anyone extending it:

- **Plan, not voxels.** The cave is a graph of nodes (x, z, floor, radius, headroom) and edges (`sunbreakLayout()`, the front's `SUNBREAK_NODES`/`SUNBREAK_EDGES` plus the maze). Edges are bucketed on an 8 m grid, so `sunbreakPlan` only looks at the few near a point. Over each point of the plan there's one floor and one roof (2.5D: no cave over a cave; the flooded level below is a separate 3D SDF). Add a room by adding a node and an edge; the floor blends along an edge, the width swells near rooms, and noise roughs both.
- **Open to the sky** where the roof would come within `ROOF_MIN` (0.55 m) of the ground near an entrance (within `ENTRANCE_CUT` of its node), and under `SUNBREAK_SKYLIGHT`. Everywhere else the roof is held at least `ROOF_THICK` (1 m) under the ground, so the rock never gets thin enough to tear in the mesh.
- **One source for every system.** Palm Cay's `CayDef.carve` (= `sunbreakCarve`) cuts the key's heightfield down to the floor where the cave is open, so the physics heightfield, the drawn ground and `cayGround` all agree. Under the roof the physics adds trimeshes built from the same rock mesh at 0.6 m, one floor (added to the ground set, so `slopeAt`/walkers stand on it) and one walls/roof body per tile, built lazily within 12 m of a walker and evicted least-recently-used past 40 tiles (`ensureSunbreak`). `sunbreakStand(x, z, ref, ground)` picks the floor or the key's top from the walker's own height; `SLOPE_DROP` (0.6 m) turns stepping off an edge into a fall (`fall.ts`).
- **The rock mesh** (`sunbreakTileSteps`/`sunbreakTileMesh`) is naive surface nets over a signed distance (`sunbreakStone`, positive in air), built in tiles of 32 cells with a ghost ring so seam vertices and normals match exactly (a test checks it). Faces are wound by the grid edge each quad crosses (not by probing the stone, which jumps between neighbouring columns at an opening's edge). The key's top is left out but for a rim round each opening, which the drawn ground leaves a hole for (`groundBuild`'s hole mask) and whose ground cover turns to bare limestone (`coverAt`'s `caveLip`), so the cut's edge doesn't show.
- **Drawn** by `client/cays-cave.ts` (`SunbreakView`, cell 0.6/0.45/0.4 m on Low/Medium/High, tiles built within a 3 ms frame budget, openings first). Each tile is split into what can be seen from the key's top (near an opening, `sunbreakSeenFromOutside`) and the inner rock, which shows only within 34 m of a camera that's inside or below the top. Low measured 470k total inside the maze (cave 65k) and 655k on the key's top by a ramp. The rock's material darkens what can't see the sky by a per-vertex `sky` value (from `sunbreakDark`), and the floor under the roof gets even less of the sky's blue fill (or it reads as water). Wading water is a per-tile sheet of opaque dark water a little above the sea's level over every low floor (the bay's surface runs under the key and would show its sky), lit by the same `sky` value as the floor.
- **Darkness and light.** `sunbreakDark` at the camera drives `World.setCaveDark` (shared with the Blackwater Caves); walkers in the cave carry a head torch from the dive-light pool when it's dark or night (no new scene lights). The camera's ceiling is the roof.
- **The cache** (`sunbreakCache()`, TreasureKind.ScavengerCache 5) pays $5,000 to each player who opens it within 2.2 m, refreshing after 20 minutes like the cave loot (`server/cave-loot.ts`, id 0xff08; drawn by `treasure-view.ts`).
- The map lists it as a Palm Cay sight.

### Isla Larga barrier island, a Miami Beach-style strip north of the highway (building: North Point and The Strip built; the Deco District specced with the owner's decisions, not built; South Pointe not yet)

**Status (2026-12-09).** The owner said go on 2026-12-08 (extend Isla Larga, 3 km, remove both backdrops), building from the north end down, one slice at a time and no next slice without their word. **Slice 1, North Point, is built:**

- The North Beach and South Beach backdrops are gone; the bay's east wall is at x 5360 (not the 5900 below, so the sea's walls keep the 320 m airspace margin `offshore.test.ts` holds them to past the outermost land).
- North Point is, for now, its own natural isle (`shared/world/north-point.ts`, a `CayDef` drawn and planted by the keys' terrain and flora, x 4601..5036, z -2371..-3001): a sand spit and cove on the north tip, a 60 m Atlantic beach, a fore-dune and back dune, the park's scrub, palms and lawns behind them, a boat landing on the bay side, and its own shallow bank (`north-point-bank.ts`). Its south shore is a plain beach until the next slice joins it to the strip. The client builds its heightfield a few rows a frame as the camera nears it (`isleFieldBuild`), so joining costs nothing.
- Three dune walkovers and the fishing pier (`north-point-works.ts`: decks stood on through `northPointStand`, skirts, piles and rails as solids; drawn by `client/north-point-works-view.ts` in the kit's deck and piling timber). The pier runs 270 m out from the park walk to a T-head over 9 m of water, with lamp posts that glow at night (no lights), benches and a sign; rod fishing works off it.
- Sea oats on the dunes (`client/sea-oats.ts`, model `cays/sea-oats` baked by `tools/assets/src/make-sea-oats.ts` from Poly Haven's CC0 grass scan), with a green dusting on the dune sand under them so the dunes read as grown over from further off.
- Cost: Low reads 470k to 610k triangles at North Point (sea oats under 40k, the works about 30k); Medium's spawn download is unchanged (the island's assets load only near it).

**Slice 2, The Strip (z -1050..-2380), is built:**

- Shore (second pass, after the owner found the first "too regular"): the Strip has no seawalled rectangle of its own any more. North Point's isle (`north-point.ts`) runs on south to z -1010 as one natural barrier island, its coast drawn with coves, points and a curving ocean beach (`STRIP_COAST`; `edgeKeys` keep North Point's own coast exactly as it was). The Strip's seven blocks (`the-strip.ts` `STRIP_BLOCKS`, each with its own bay-side edge) and its beach are made ground standing on that isle (`CayDef.made`: the isle's ground drops away under them, ramps to street level round them, nothing wild grows on them, the physics skips its relief there). `level` flattens the isle to street level along the Strip, and fore-dunes with gaps at the beach paths run behind the beach. The canal is gone (it read as part of the regularity); a cove promenade in block 4 takes its place. Tests: `strip-shore.test.ts`.
- North Point's view draws the long isle in 150 m bands (`cays-view.ts` `bandsOf`): each band's ground only within the near range of the camera, the coarse proxy's same band standing in for the rest; its palms and thickets only within `LONG_ISLE_PALMS` of the camera.
- Ten towers, 38 to 152 m, no two alike in footprint, height or setback (long low hotels, slim glass towers, balcony slabs, two on podiums at the pavement), three MiMo motels between them, 21 Bay Road waterfront estates and 19 low-rise flats. **All solid, not destructible:** the towers alone would be some 65,000 chunks (the city is about 10,500), past the 16-bit chunk ids and far over `rebuilds.test`'s open-time gate. They stay solid until destruction can load buildings lazily.
- Every tower has a swimmable pool deck on its ocean side (`strip-pools.ts`: a pit in the land's slab, entry treads, a waist-deep shallow end, a 2.2 m deep end, all in `SWIM_POOLS`; drawn by `client/strip-pools-view.ts`, the water glowing after dark), loungers, palms and beds round it.
- A 1.3 km timber boardwalk on the dune line (`strip-works.ts`, `client/strip-works-view.ts`): ramps at both ends and six access crossings, rails, lamps that glow at night.
- The beach and gardens (`strip-dressing.ts`, drawn by the town's `IslaDressingView` with a site of its own): six lifeguard towers, four rows of umbrella sets in front of each tower, sea grape and dune grass on the dune, palms along the beachwalk and in the gardens, hedges and beds on Bay Road.
- Cost: Low reads 525k to 745k triangles at six player views on the Strip (the beach's loungers draw in 120 m tiles near the camera on Low: frames within 90 m, canopies within 220 m); Medium's spawn download is unchanged. The facades are still the city kit's balcony, glass and Deco hotel looks. Next: private docks for the estates and the far skyline proxy from the mainland.


#### Slice 3, the Deco District: real South Beach (spec only, 2026-12-10, owner decisions recorded: not built until the owner says go)

> **Superseded in part (2026-12-10):** real South Beach is now built at 1:1 in the separate Miami area north of the map ([docs/MIAMI-ISLAND.md](MIAMI-ISLAND.md)). This slice's *location on Isla Larga* and its *"what gets cut"* compression no longer apply. Everything else below (the iconic list and parody names, the Deco kit, neon, nightlife, crowds, lazy destruction, the owner's decisions) carries over as the spec for Miami phases MI2, MI5 to MI7, MI13 and MI14.

The owner's ask (2026-12-10): "spec out the Deco District next", meaning real South Beach: Ocean Drive's Art Deco hotels with neon, sidewalk cafés, clubs and things to do, drunk people and dense crowds. They also said the Strip's towers are "all boxes" (issue #1169) and the Strip still looks generated. So this slice is held to a stricter rule than the first two: **the buildings you see from the street are hand-built, one at a time, as close lookalikes of the real Ocean Drive, Collins Avenue and Washington Avenue buildings (renamed), on a street plan taken from OpenStreetMap. Procedural generation is only for filler you don't look at.** Plan image: [`docs/deco-district.svg`](deco-district.svg) (to scale, numbered buildings).

**Where it is.** z -170..-1050 on Isla Larga, between South Pointe (today's town, north edge about z -150) and the Strip's south street (z -1062). Today that is open water: the Strip's isle ends in a beach at z -1010 and Isla's own outline stops at about z -160. Phase D1 joins them: the long isle in `north-point.ts` carries on south (its `STRIP_COAST` south-end corners are replaced by the Deco coast) until it overlaps Isla's north shore, so the island is one shoreline from North Point to the south tip. The Atlantic beach swings in from x about 5015 to meet Isla's north-east corner (x 4843) around z -200, as South Beach's beach wraps round South Pointe. If the brother supplies the south end (South Pointe), it meets this slice at a clean line at z -170: our streets end in T junctions there and nothing of ours crosses it.

##### Blueprint: OpenStreetMap, compressed to fit (revision 2026-12-10)

The owner then asked for it to look **as close to real South Beach as we can get**, while the rest of the map stays as it is. So the district is laid out from real data, not drawn freehand:

- **Source: OpenStreetMap** (ODbL). Building footprints, `height` and `building:levels` tags, the street grid, Lummus Park, the beachwalk and the shoreline between 5th and 17th Street, pulled once by a tool script (`tools/osm/`, Overpass API) into a checked-in data file. ODbL needs the credit "© OpenStreetMap contributors" (in `CREDITS.md` and the in-game credits) and the extracted data file stays under ODbL with a notice. Where a building has no height tag, its storeys are counted from photos. (The cloud threads' first try at the Overpass API was cut off by the network proxy; if it keeps failing, the owner allows the host or the extract is taken from a Geofabrik Florida download.)
- **Not used:** Google Maps, Street View, Earth or Photorealistic 3D Tiles (their terms forbid it). Facade reference comes from photos (Wikimedia Commons, Mapillary) used as reference only, never as textures.
- **Projection:** lat/lon to local metres, turned so Ocean Drive runs along z (it runs a few degrees east of north in reality), and placed with Ocean Drive at x 4856.
- **What gets cut, honestly.** Real Ocean Drive from 5th to 15th Street is about 1.6 km; the district has 880 m between South Pointe and the Strip, with room for 6th to 15th on Ocean Drive in about 730 m and Española Way, Lincoln Road and the big Collins hotels in the last 150 m. **Buildings are never scaled** (a squashed doorway looks wrong at once). Instead every iconic building keeps its true footprint, height and order, and the length comes out of the gaps: about 40 % of the lots between them (modern infill, the plainest small hotels) are dropped, and blocks are about 85 m long instead of about 150. 5th Street itself is Isla's boulevard (the highway landing plays the MacArthur Causeway's part). Across the island the real cross-section from Washington to the sea is kept close to true (Washington, Collins, the hotel row, Ocean Drive, Lummus Park, the beach), but the real 1.2 km of residential grid west of Washington (Drexel to West Avenue) collapses into one bayside block and West Avenue.
- **Street names:** the real ones (Ocean Drive, Collins Avenue, Washington Avenue, Española Way, Lincoln Road, the numbered streets), since street names aren't anyone's trademark; only buildings get parody names. The Strip's "Collins Avenue" becomes Collins Avenue to match when D1 lands. A one-line change if the owner prefers made-up names.

##### Layout (west to east, as South Beach runs bay to ocean)

| Strip | x | What it is (real stand-in) |
| --- | --- | --- |
| Bay shore and bayside walk | about 4550..4610 | Seawall and bulkheads, the marina at Lincoln Road's west end |
| West Avenue | 4615 | Low flats and small apartment blocks: **filler** |
| Washington Avenue | 4680 (`AV_WEST`, the Strip's Bay Road under another name) | The club strip: M3, Twirl, bars, the Wolfsonia, the diner, the post office rotunda, police headquarters, tattoo, pizza and liquor stores |
| Collins Avenue | 4775 (`AV_EAST`) | The Tiffeny, Essix House, the Marlon, the Wobster, then the Nationale, Delayno and Rally at the north end |
| Hotel row | 4782..4846 | Two rows back to back: Collins hotels facing west, Ocean Drive hotels facing east |
| Café terraces | 4846..4851 | Tables, umbrellas and hostess stands on the pavement in front of every Ocean Drive hotel |
| **Ocean Drive** | 4851..4862 | Two slow lanes, parking on the park side |
| Palm park and beachwalk | 4862..4925 | Lummus Park: rows of palms, lawn, a wavy paved beachwalk, kiosks, restrooms |
| Beach | 4925..about 5015 | Volleyball, muscle beach, lifeguard towers, sunbathers, the rescue HQ |

Numbered streets (exact z from the OSM blueprint in D1, roughly): 6th -180, 7th -265, 8th -350, 9th -440, 10th -525, 11th -610, 12th -700, 13th -790, 14th -850, 15th -910 (Ocean Drive ends in a T there, as it does), Lincoln Road -985, then the Strip's first street at -1062. Every end is a T. Two pedestrian streets: **Española Way** (just north of 14th, west of Washington), the pink Mediterranean lane with string lights and café tables; and **Lincoln Road** (pedestrian from the bayside marina to Washington, then a street to Collins), with shade canopies, fountains, shops, the Colonie Theatre and restaurant tables down the middle.

##### The iconic buildings (every one people recognise, renamed)

The owner's rule (2026-12-10): **every South Beach building people recognise is in, at its real size, shape and place in the order. Only non-iconic lots are trimmed.** Names and signs are parodies (the owner's example: the Clevelander becomes the Brooklyner), because real hotel names and logos are trademarks. The buildings themselves can be close lookalikes: US copyright doesn't cover the design of buildings finished before December 1990, and every one of these is older. Trade dress claims on a building's look are rare, but this is not legal advice. The real lifeguard towers are the exception: they are recent individual artworks (still under copyright), so ours are our own designs in the same spirit.

**Ocean Drive, west side, south to north** (real address, then the parody name):

| # | Real building | Parody name | What has to read |
| --- | --- | --- | --- |
| 1 | Park Central (640) | Park Centrale | 7 storeys, grey with violet trim, central fin |
| 2 | Majestic (660) | The Majestique | Central tower with a stepped fin and neon name |
| 3 | Avalon (700) | The Avalone | Streamline corner, horizontal bands, rooftop name sign |
| 4 | Beacon (720) | The Deacon | Pastel bands, porch café |
| 5 | Colony (736) | The Coloni | White, blue neon vertical blade and canopy: the most photographed |
| 6 | News Café (800, ground floor) | Views Café | The sidewalk café itself, tables under umbrellas |
| 7 | Pelican (826) | The Pelicano | Small, quirky, café on the porch |
| 8 | Waldorf Towers (860) | Wallsdorf Towers | Round corner tower with the lighthouse-like lantern |
| 9 | Mango's Tropical Café (900) | Mangle's Tropical Café | Tropical yellow and green, open front, dancers on the bar. **Enterable club** |
| 10 | Breakwater (940) | The Breakwaiter | Symmetrical, tall central neon fin with the name, blue and yellow |
| 11 | Edison (960) | The Addison | Mediterranean Revival, arcaded porch |
| 12 | Art Deco Welcome Center (1001, park side) | Deco Welcome Center | Streamline pavilion in the park |
| 13 | Clevelander (1020) | **The Brooklyner** | Pool-bar hotel: street-level pool deck, bar, DJ, glass-block bar front. Day-and-night party |
| 14 | Congress (1052) | The Congrats | Long three-storey front with eyebrow bands |
| 15 | Casa Casuarina / Versace Mansion (1116) | Casa Casualina | Walled Mediterranean villa, courtyard, the steps where people take photos |
| 16 | Victor (1144) | Hotel Vector | Deco tower behind a porch café |
| 17 | Tides (1220) | The Tydes | 10 storeys of keystone, porthole windows, the tallest on the drive |
| 18 | Leslie (1244) | The Lesley | Yellow, white eyebrows in three bands |
| 19 | Carlyle (1250) | The Carlysle | Three bays, stacked eyebrows, triple fins, stepped crown |
| 20 | Cardozo (1300) | The Cardoza | Streamline Moderne, rounded corners, wraparound eyebrows |
| 21 | Winter Haven (1400) | Winter Heaven | Corner hotel at the north end with a tall neon fin |

**Collins Avenue:** Tiffany / The Hotel (801, the spire with the neon name) as **The Tiffeny**; Essex House (1001, porthole corner, neon spire) as **Essix House**; Marlin (1200) as **The Marlon**; The Webster (1220, the deco store) as **The Wobster**; and at the north end, where Ocean Drive has stopped and the big hotels run straight to the beach, the National (1677, dome tower and the long pool) as **The Nationale**, the Delano (1685, white stepped finned tower) as **The Delayno** and the Raleigh (1775, the famous curved pool) as **The Rally**.

**Washington Avenue and beyond:** the Wolfsonian (1001, Mediterranean tower with the ornate portal) as **The Wolfsonia**; the 11th Street Diner (the steel railcar diner) as **Eleventh Hour Diner**; the police headquarters (1100); M2 (the club in the old Mansion theatre, 1235) as **M3**, Twist (1057) as **Twirl**, both **enterable clubs**; the post office (1300, Streamline rotunda); **Española Way** (the pink Mediterranean lane with string lights, Kill Your Idle and Lost Weakend); **Lincoln Road** (the pedestrian mall, with the Colony Theatre as **Colonie Theatre**). On the beach: the Ocean Rescue headquarters (Streamline, at 10th Street) as the beach rescue HQ.

About 37 buildings in all. Non-iconic lots (modern infill, plainer small hotels, most of Collins between the landmarks, everything west of Washington) are either dropped or filled with kit filler in the district's palettes, solid. The Fontainebleau and the other mid-beach towers are not South Beach: they belong to the Strip (#1169).

**What "hand-built" means in the code.** Each iconic building is a facade record in shared data (`deco-district.ts`), written by hand from its OSM footprint and reference photos: its massing (main block, towers, setbacks, rounded corners), its bays storey by storey, where each eyebrow, porthole, fin, glass-block panel, keystone band and sign goes, its real colours and its parody sign text. No hashes, no random styles. The kit (`client/src/kit/`) assembles the record from new Deco pieces, so destruction still cuts the building along its `fracture()` chunks, exactly as the city's buildings are cut. New kit pieces: eyebrow ledge (straight and wraparound), porthole, glass-block panel, vertical fin (plain, stepped, with a sign face), rounded-corner wall panels (Streamline curves), ziggurat and stepped parapet crowns, speed-line bands, keystone cladding, terrazzo porch floor, tubular porch rail, canvas awning, arched loggia (for the Mediterranean ones) and barrel-tile roof. A few shapes the kit can't make well (the Versace villa's courtyard, the Raleigh's pool) may be bespoke meshes with solid collision. A test checks every building in the iconic list exists, in the real order along its street.

**Process (so the owner isn't surprised by the look).** D2 builds four first, the Breakwaiter, the Coloni, the Cardoza and Casa Casualina (a fin hotel, a neon canopy hotel, a Streamline curve and the Mediterranean villa), screenshots each next to a photo of the real one by day and night, and waits for the owner's word before the rest. Each building is checked in the game with screenshots before it counts as done.

##### Neon and night

- **Neon is emissive, never lights.** Sign letters and tube outlines are code-built on emissive cards and strips (`signs.ts`'s canvas text), one merged mesh per block, with a slow flicker uniform on a few old signs. Nothing joins the fixed light pool: `__game.lightKeyChanges` stays 0. Medium and High get their glow from bloom; Low has no bloom, so each sign gets an additive halo card. Porch ceilings and terraces glow from emissive cove strips, and the Brooklyner's pool from its water shader, as the Strip's pools do.
- **The catch: rooms are held at 14:00.** The day-night cycle is off by default (it cost frame time), so today nobody would see the neon at night except with `?time=22`. Open question 1 below. Whatever the answer, neon is visible by day as coloured tubes, and the district is busy by day (cafés, beach) as well as by night (clubs).

##### The real nightlife (checked 2026-12-10)

The owner asked whether this really has South Beach's clubs. The first draft had only Mango's, Mansion and the Clevelander, so here is the real scene, checked against current guides (December 2026). Statuses come from web listings, not visits, so D5 checks them again before building. South Beach's late-night scene is quieter than it was: guides say several big rooms closed and the city tightened late-night alcohol rules, so Washington Avenue now leans to dance bars and smaller clubs.

| Real venue | Where | Status | Parody | In the game |
| --- | --- | --- | --- | --- |
| Mango's Tropical Café | 900 Ocean Dr | Open: Latin music, salsa, dancers, show and club in one | Mangle's Tropical Café | **Enterable**: stage, dancers on the bar, salsa floor |
| Clevelander | 1020 Ocean Dr | Open: pool bar and DJ | The Brooklyner | **Open-air**: street-level pool deck party (Beach Club system) |
| Palace | 1052 Ocean Dr (Congress Hotel's ground floor) | Open: LGBTQ+ bar since 1988, famous for drag shows that spill onto the pavement | The Palais | **Facade plus street show**: drag performers on the sidewalk and in the road outside, crowd watching (anchored NPCs, no interior) |
| M2 (in the old Mansion, a 1930s theatre) | 1235 Washington Ave | Open: the big room of South Beach, festival-style production. Mansion itself closed years ago | **M3** (in the old theatre) | **Enterable**: the big club: dance floor, DJ booth, VIP balcony, queue and bouncer |
| Twist | 1057 Washington Ave | Open: LGBTQ+ club, two floors, seven bars, three dance floors, drag, no cover | Twirl | **Enterable**: smaller, several bars, two floors |
| Kill Your Idol | 222 Española Way | Open: dive bar, late | Kill Your Idle | **Enterable**: one-room dive bar (bar drinks), the cheap drunk |
| Lost Weekend | 218 Española Way | Open: dive bar with pool tables, very late | Lost Weakend | Facade (pool tables seen through the door) |
| Do Not Sit On The Furniture | 423 16th St | Open: small underground house club | Do Not Sit On The Sofa | Facade |
| News Café | 800 Ocean Dr | Open: the 24-hour sidewalk café | Views Café | Café seating (sit and order) |
| Story | 136 Collins Ave | Closed (shut when a 2 a.m. liquor cutoff came in; property sold) | | Not here: south of 5th, outside the district anyway |
| Mynt Lounge | 1921 Collins Ave | Open Thursday to Saturday (relaunched 2026) | Mint Condition | North of Lincoln Road: goes on the Strip's south end later, not this slice |
| Basement (Miami EDITION), Wall (W South Beach) | 2901 and 2201 Collins Ave | Not checked (no current listing found) | | Mid-beach: the Strip's, not this slice |
| LIV (Fontainebleau) | 4441 Collins Ave | Open | | Mid-beach: the Strip's (#1169), not this slice |

**Enterable: four** (Mangle's, M3, Twirl, Kill Your Idle) plus the Brooklyner's open-air pool deck; every other venue is a lit facade with its crowd outside. Each interior costs a hand-laid room, its crowd and its draws, so four is the most that keeps D5 a single phase.

##### Nightlife and things to do

- **Clubs (4 enterable, table above): M3, Mangle's, Twirl and Kill Your Idle.** They reuse Club Lucero's walk-in interior system (`club-interior.ts`, the dancers' `PartyAct` and the crowd allowance in `people-rank.ts`) and the bars' drinks (`drink.ts`, drunkenness and passing out, `drunk-fx.ts`). Each interior is laid out by hand: M3 a big dance floor in an old theatre with a DJ booth and VIP balcony; Twirl two floors of bars and dance floors; Kill Your Idle a cramped dive bar; Mangle's a restaurant with a stage and dancers on the bar. A bouncer and a queue outside; paying (wallet) skips the queue, starting a fight gets you thrown out.
- **The Brooklyner's pool deck:** the Beach Club party system (`beach-club.ts`, 34 partiers, sleep without players) on a street-level pool deck, swimmable (`SWIM_POOLS`).
- **Sidewalk cafés:** sit at a terrace table and order (the bar's drink flow, served at the table), with giant cocktail glasses. Hostesses with menus call to passers-by (barks, not text).
- **On the beach and the park:** the 2v2 volleyball game on one court (the other two with posed players), a muscle-beach gym (pull-up bars and benches with workout loops), lifeguard towers you can climb, rollerbladers and skateboarders on the beachwalk, and a banner plane flying the beach (shared and deterministic from the tick, like the gulls).
- **Cruising:** Ocean Drive traffic is held to about 25 mph with music from open cars, and exotic cars park along the park side (`ISLA_PARKING` style).
- **Drunk people (new).** Today only players get drunk. Pedestrians near the clubs and the Brooklyner get a drunk level from the venue's crowd and the hour: they weave as they walk, sit on kerbs, throw up, argue and shove each other, stumble into the road (traffic brakes for them, as for anyone), and pass out on the beach (a sleeping NPC, so it costs nothing). The weave is a client offset round the server's position, deterministic from the walker's id and the tick, small enough (under 0.5 m) that hits still land where the server says. Clips: CMU mocap subject 137 has drunk walk, drunk wait and drunk pick-up takes (CMU's licence allows any use; to be checked when baked), retargeted through `tools/rig` as the CMU idles and party clips were.

##### Crowds (the hardest part, honestly)

The client draws only the nearest **6 / 12 / 16 street pedestrians (Low / Medium / High) plus 18 / 24 / 34 partiers**, each a skinned mesh with its own mixer (`main.ts` `pedLimit`, `partyLimit`). That is why the city never feels crowded, and raising the limits as they are would blow the frame-time and draw budgets. Real Ocean Drive on a Saturday night has thousands of people; that is out of reach in a browser. The closest honest target:

- **A crowd tier for the people past the nearest few.** Beyond about 25 m, people are drawn as GPU-instanced bodies with their clips baked into vertex-animation textures (one draw per look batch, no mixer, no skeleton), from the same Rocketbox characters. Whoever comes near swaps to the full skinned person. Target **about 120 people in view on Medium and about 50 on Low** on Ocean Drive at night, within the draw budget (270 line on Low) and the frame time. This is new rendering work (D5) and benefits the Strip and the Beach Club too.
- **Server: most of the crowd is anchored, not walking.** Café diners, club queues, dancers, sunbathers and drunks passed out on the beach are server NPCs in a sleeping pose state (a position, a pose and a look, no per-tick work) until disturbed, then ordinary pedestrians who flee. Only walkers cost tick time: the island rule (walkers within 450 m of a player, cleared past 650 m) stays, with the district's walker cap raised from `ISLE_PEDS` 12 to a per-district number measured with `pnpm perf:server` against the 2 ms tick gate. Never client-only people: players shoot them, and every client has to agree.
- People are sent only within range (as Club Lucero's 120 m), so the snapshot doesn't grow for players elsewhere.

##### Destruction (the second risk)

Chunk count goes with footprint area times height. A rough count from the destruction panel and tile sizes (2.6 m panels, 3 m slab tiles): a 3 to 4 storey Ocean Drive hotel is about 400 to 600 chunks, so the 21 Ocean Drive buildings, the seven Collins hotels and the Washington landmarks are about 15,000, more than the whole city's 10,500, and room construction already reads about 110 to 120 ms against `rebuilds.test`'s 120 ms gate. The Strip's towers were made solid for the same reason. So:

- **D0 makes destruction tables lazy per district**: built the first time a player comes within range or anything hits a building there, freed when the district empties, with chunk ids per district so the 16-bit ids don't run out. This is also what the Strip's landmark towers (#1169) need to become destructible.
- With that, **the Ocean Drive hotels, the clubs and the Washington Avenue heroes are destructible** (they're the set pieces you'd want to blow up), and the filler is solid. If D0 can't be made to fit the gate, the heroes are built solid first and switched on when it does, rather than holding the district up.

##### Assets (source first)

- **Materials:** existing stucco, glass and concrete sets first. New sets from ambientCG or Poly Haven (CC0): terrazzo, keystone (coral stone), painted stucco, glass block, barrel tile, canvas. Encoded to KTX2 by the pipeline.
- **Props:** existing palms, café furniture (Caffè Lanterna's), umbrellas, loungers, street furniture, cars and the volleyball set first. Missing ones (bistro chairs, hostess stands, DJ booth, gym bars, the railcar diner) from CC0 sources first, then CC BY Sketchfab, each in `CREDITS.md` with `pnpm assets:credits`.
- **Buildings and lifeguard towers are code-built** in the kit (so destruction works and the parody signs are ours); downloadable models of these hotels are rare, rarely openly licensed and carry the real names. The lifeguard towers are each a different design in bright colours (our own, not copies of the real towers, which are individual artworks).
- **Reference photos** stay as links in the issue, not in the repo.

##### Performance (budgets are never raised)

- **Spawn: no change.** The district is about 4.7 km from spawn; it is in the far proxy only. Medium's first download is unchanged: the district's code is a lazy chunk with the island's and its materials and props load within range.
- **On the island:** new perf positions on Ocean Drive (day and night), Washington Avenue at the clubs, inside M3 and on the beach at the volleyball courts, each under Low's 800k triangles and the 270-draw line. Facades merged per material per block, windows in the facade shader, neon one merged mesh per block, flora as cards, dressing instanced, the far side of the district drawn as the kit's far shell past 150 m on Low.
- **Server:** tick and memory checked with `pnpm perf:server` before and after each phase (memory target under +10 MB); no database or network calls in the tick.

##### Phases (one PR each, each checked in the game with screenshots on Low and Medium, day and night)

- **D0 Groundwork:** lazy destruction per district; the crowd tier's groundwork (vertex-animation bake in the asset pipeline).
- **D1 Geography:** the joined coast, the bank (bay flat, Atlantic shelf), streets and lots, the palm park, beachwalk and beach, the map tile, POIs and `PLACES` entries (`?at=ocean-drive`, `?at=washington-ave`, `?at=lincoln-road`), and the OSM import tool and data file.
- **D2 Ocean Drive, part 1:** the new Deco kit pieces and materials, and four hero hotels. **Owner review before going on.**
- **D3 Ocean Drive, part 2, and Collins Avenue:** the rest of Ocean Drive, the seven Collins hotels, café terraces, neon.
- **D4 Washington Avenue, Lincoln Road and Española Way:** clubs (exteriors), the Wolfsonia, diner, post office, police, theatre, marina, the filler blocks.
- **D5 Nightlife and crowds:** the three club interiors, the Brooklyner's pool deck party, café seating, drunk people, the crowd tier, anchored crowds.
- **D6 Beach life and polish:** volleyball, muscle beach, lifeguard towers, rescue HQ, sunbathers, banner plane, cruising and parking, the perf positions in the perf check, a realism pass.

##### Tests

- **Vitest:** the coast is joined (one isle from North Point to Isla's town, no gap); every building 15 m inland and clear of roads by the city rule; every street end a T and every lane reachable from the highway; every building in the iconic list is present in its real order, and its footprint matches the OSM one within 0.5 m (no building scaled); café seats and club interiors are reachable; drunk walkers stay within 0.5 m of their server position; lazy destruction builds and frees a district with identical chunks either way.
- **Server:** room construction under the rebuilds gate; tick and memory with the district full (`pnpm perf:server`).
- **Perf:** spawn unchanged; the new positions within budget; Medium's first download under 15 MB.
- **Screenshots:** Ocean Drive by day and night from the pavement and from the park, each iconic building next to a photo of the real one, the club interiors, the beach, the mall, and the district from the high bridge.

##### Owner decisions (2026-12-10)

The owner took every recommended pick ("Yeah, that's fine"). Still spec only: nothing is built until they say go.

1. **Night:** a "Free Roam: Night" choice in the lobby, its rooms held at 22:00. Other rooms stay at 14:00.
2. **Destruction:** the Ocean Drive hotels, the clubs and the Washington Avenue heroes are destructible through lazy destruction tables per district (D0); filler is solid.
3. **Crowds:** build the instanced crowd tier (about 120 people in view on Medium, 50 on Low).
4. **The brother's south side:** the Deco District is ours; if he supplies South Pointe, it meets this slice at z -170.
5. **Names:** real street names (the Strip's renamed to match), parody building names (the owner's "different names are fine", e.g. the Clevelander as the Brooklyner).
6. **Real South Beach (revision):** laid out from OpenStreetMap; every recognisable building in, at true size; only non-iconic lots trimmed.

##### Open questions as asked (recommended picks first)

1. **How do players see it at night?** (a) **Recommended:** a "Free Roam: Night" choice in the lobby, rooms held at 22:00, so night costs only those rooms; (b) turn the day-night cycle back on everywhere (costs frame time); (c) leave every room at 14:00 and only show neon by day.
2. **Destructible hotels?** **Recommended:** yes for the Ocean Drive hotels, clubs and Washington heroes, through lazy destruction (D0); filler solid. Or keep it all solid like the Strip.
3. **Crowd tier?** **Recommended:** build it (about 120 people in view on Medium, 50 on Low). Without it, the district is as sparse as the rest of the city (12 / 6 people drawn).
4. **The brother's south side.** **Recommended:** the Deco District is ours; if he supplies South Pointe it meets us at z -170. His Isla resorts, boardwalk casinos and stage would be re-fitted there, not here.
5. **Names** were working names. Superseded by the real-South-Beach revision: real street names, parody building names.

The owner asked (2026-12-09) for "a new tall and relatively narrow barrier island north of Isla Larga ... like Miami Beach. Or you can just extend Isla Larga altogether." This is the plan. Diagram: [`docs/barrier-island.svg`](barrier-island.svg) (plan view and a cross-section, to scale). Nothing here touches the airport island, its drawbridge or the trumpet (the owner is using their brother's airport).

#### Recommendation: extend Isla Larga north, don't add a second island

Three ways to get there were compared:

| | A. New island north of Isla, joined by a bridge | **B. Extend Isla Larga north (recommended)** | C. Make the North Beach backdrop playable |
| --- | --- | --- | --- |
| Where | x 4550..5050, z -350..-3000, with a cut between it and Isla | Isla's own outline grows north to z -3000 and east to x 5040 | Where the far region already is: x 5260..5725, z -4000..-260 |
| Road link | A second bascule (`shared/bridge.ts`, 90 m) over a cut, a second traffic link, and the bridge's open schedule closes the only road in | **None new.** The highway already lands on Isla's west shore; its avenues just carry on north | A new 500 to 700 m causeway east from Isla, over open ocean |
| New lands | Two (island and bridge land) | **One outline edit** to a land that already has a heightfield, beach, map tile and town | One, plus the causeway |
| Fits the real place | South Beach and Miami Beach are one island; a cut at 5th Street would be wrong | **Matches Miami:** the causeway lands near the south tip (as the MacArthur does), with the deco strip north of it and the towers further up | The island would sit east of Isla's beach and block its ocean view, and its bounds (beyond x 5165) need the sea pushed out anyway |
| Work | Most | **Least** | Middle, but the backdrop's coast is tuned for a squeezed far view, not for walking |

**B is the easiest and the most Miami-like.** The name fits too: *Isla Larga* means "long island". Keep the name; the new parts get district names (below). A drawbridge-free road keeps the island reachable at 200 mph over the high bridge without ever waiting on a bascule.

Cost of B that A wouldn't have: Isla's east beach and its dressing (umbrellas, loungers, lifeguard towers from `isla-dressing.ts`) move east to the new Atlantic shore, and Isla's coast is re-seeded, so the town's shore tests (buildings 15 m inland, beach unbroken) run against the new outline. Both are small.

#### Clashes with the keys and Sawgrass Island: none

Palm Cay, Mangrove Key, Turtle Rocks (x 925..2197) and Sawgrass Island (envelope x 820..2230, z -990..-2990) all sit **west of the cruise channel** (x 2400..2600). The barrier island's bay shore is at x 4520 or more, so it is 1.9 km east of the channel and 2.3 km east of Sawgrass. The open water between them becomes "the bay" (a Biscayne Bay stand-in). The channel keeps its 200 m width, 80 m clearance and 15 m depth (the existing channel and vessel-sweep tests must still pass), and its north mouth stays open.

What does clash is far scenery: the **North Beach** and **South Beach** backdrop regions (`regions.ts`, carried east of the crossing by `EAST_SHIFT`) stand 220 m east of the new Atlantic beach, so the ocean would look out onto another island. **Remove both** (they were the barrier-island backdrop; the playable island takes that role) and push the sea's east wall out so the Atlantic side is open sea to the horizon, as on a real barrier island.

#### Size, shape and sea bounds

- **Envelope:** about x 4520..5040, z +154..-3000: **3.15 km long**, 380 to 500 m wide (Miami Beach is about 11 km by 0.5 to 1.5 km; this keeps the proportion and the narrowness at a third of the length). Narrowest (about 380 m) at mid-Strip, z -1650.
- **Atlantic (east) shore:** one long, smooth, slightly convex beach from the south tip to the north tip (x about 5000..5040), as barrier-island ocean shores are. **Bay (west) shore:** ragged, with seawalls and bulkheads, a marina bight at z about -820, and small points.
- **Today's Isla stays put** as the south end ("South Pointe"): the highway landing at x 4593, z -9, the boulevard, the 20 town buildings and the airport untouched. Its avenues `AV_WEST` (x 4680) and `AV_EAST` (x 4775) carry on north as the island's spine roads.
- **Sea bounds:** `BAY_BOUNDS.east` 5165 → **5900** (900 m of Atlantic past the beach), and `GLADE_ANNEX` widens to **x 560..5900, z -3300..520**, so the sea north of the old wall is one rectangle from Sawgrass to the Atlantic. `seaWalls()` and `SEA_EXTENT` follow; `AIRSPACE_MARGIN` stays tied to the walls (offshore.test). `BACKDROP_BAY` stays as it is, so reefs, wrecks, sea life and smuggling drops don't spread over the new water.
- **Seabed:** the open sea out there is about 59 m deep, which is wrong for both sides. A new bank (like `cay-bank.ts`): on the **bay** side a flat 3 to 4 m deep for about 400 m off the bulkheads, then falling to the deep floor; on the **Atlantic** side the beach's slope runs into a sand shelf 6 to 12 m deep about 300 m out, then the drop. Boats moor on the bay side; the surf is on the Atlantic side.

#### Districts, south to north

| District | z | What's there |
| --- | --- | --- |
| **South Pointe** (today's Isla town) | +154..-170 | Unchanged town. The beach moves east with the new shore. A short jetty and a park at the south tip are optional polish. |
| **Deco District** (detailed spec above, slice 3) | -170..-1050 | The Ocean Drive stand-in, **Shore Drive**: a single row of about 24 low-rise art deco hotels (3 to 4 storeys, 18 to 30 m frontages) facing east across the drive to a palm park and the beach. Pastel stucco, eyebrow ledges, porthole windows, vertical fin signs with neon, porches with café tables under awnings. Behind them **Atlantic Avenue** (the Collins stand-in, `AV_EAST` carried on) with shops and flats, then **Meridian Avenue** (`AV_WEST` carried on), low flats and **Bay Road** on the bay. A pedestrian-only shopping street (a Lincoln Road stand-in) crosses east-west at about z -760, ending at the bayside **marina**. |
| **The Strip** | -1050..-2350 | The Collins Avenue towers: **12 to 16 condo and hotel towers**, 60 to 130 m, stucco and glass, along the beach side of Atlantic Avenue, with pools and cabanas on their beach decks. A **canal** (an Indian Creek stand-in, about 25 m wide, boat-deep) runs north-south just west of Atlantic Avenue, with mansions and docks between the canal and Bay Road. |
| **North Point** | -2350..-3000 | Lower, older North Beach-style blocks thinning into a **dune park** at the tip, with sea grape and sea oats, and a **timber fishing pier** about 250 m out into the Atlantic at z about -2520 (rod fishing, `#711`, reuses it). |

Street grid: the island is long north-south, so the axis-aligned `Road` type fits it as is: three long `ns` avenues (Bay Road, Meridian, Atlantic) plus Shore Drive in the Deco District, and `ew` cross streets every 110 to 160 m. Every end is a T (no dead ends), as in Isla's grid.

#### The beach (whole Atlantic side)

- **One beach the full 3.15 km**, 80 to 110 m from the dune line to the water. Dry sand, a wet swash band and wrack line from the existing shore shader (`#980`), and wave run-up on the shelf. Lifeguard towers every 250 m or so (the existing stands from `#980`, recoloured in Miami pastels), umbrellas and loungers in clusters by the hotels and towers (the Isla dressing set), volleyball nets, and beach access paths through the dunes every block.
- **Beachgoers:** sunbathers and swimmers are **server NPCs that sleep** (a pose and a position, no per-tick work) until a player is near or something disturbs them, then they become ordinary pedestrians and flee. Never client-only (players shoot them, and every client must agree). A cap per room and per district keeps the tick flat.

#### Boardwalk and beachwalk

Miami Beach has a paved beachwalk in South Beach and a raised timber boardwalk mid-beach. Same here:

- **Beachwalk** (Deco District): a paved path along the palm park's dune edge, z -170..-1050.
- **Boardwalk** (The Strip): a raised timber boardwalk on piles along the dune line, z -1050..-2350, 4 m wide with rails, ramps down to the beach every 150 m, lamps and benches. Walkers use it as a sidewalk; bikes and the skateboard ride it; cars can't (bollards at every street end). Timber planks from an ambientCG CC0 wood set, with dune grass under it.

#### Bayside

Bulkheads and seawall along the bay with a bayside walk, the marina at the end of the pedestrian street (slips, a fuel dock, a boat rental like the jet-ski rentals, moored boats from the existing fleet), private docks on the Strip's canal and bay frontage, and a sunset bar or two. Bay views look west to the high bridge, the keys and Sawgrass Island.

#### Connections

- **Road:** the existing highway and high bridge only. It lands at South Pointe, and the avenues run north. No new bridge or causeway in this plan.
- **Boat:** the bay side is reachable from the keys and Sawgrass by crossing the channel; the Atlantic side from the open sea.
- **Air:** helicopters can land on the tower roofs (the existing roof bulkheads) and the dune park.
- **Later, optional:** a low causeway west from the Strip to a chain of small residential bay islands (a Venetian Causeway stand-in). Not in this plan; it would need its own spec.

#### Assets (source first)

- **Buildings are code-built in the existing kit** (`client/src/kit/`), as Isla's town is: deco hotels and towers are footprints with new facade styles (pastel stucco, eyebrows, glass-block, porthole and ribbon windows), not downloaded models. No sourced deco hotels: the ones online copy real, named hotels.
- **Materials:** existing stucco, glass and concrete sets first; any new stucco, terrazzo, plank or sand textures from **Poly Haven** or **ambientCG** (CC0), encoded to KTX2 by the pipeline.
- **Props:** existing palms, umbrellas, loungers, lifeguard stands, street furniture and cars. Sea grape and sea oats via the card-bake pipeline used for the keys' scrub (`make-cay-scrub.ts`), from a CC0 or CC BY source. Neon is code-built (canvas text on emissive cards, no lights).
- Record anything new in `CREDITS.md` and run `pnpm assets:credits`.

#### Performance (budgets are never raised)

- **Low at spawn (under 800k triangles; about 719k worst today): no change.** The island is 4.5 km or more from spawn, so it is only ever in the squeezed far layer there. Its far proxy (tower and hotel silhouettes, the beach strip) replaces the North Beach and South Beach backdrop it removes; target **at most 1.5k triangles and 2 draws**, at or under what those two regions cost in `skyline.ts`. Measured at spawn before and after.
- **Low on the island:** new perf positions on Shore Drive, the Strip, the boardwalk and the bay at the marina, each under 800k triangles and the 270-draw line. That needs: facades merged per material per 300 m cell; windows in the facade shader, not geometry; towers as a lit box with a window texture past 150 m on Low; flora as cards; dressing instanced. **Honest ceiling:** a wall of 40-storey towers at real density isn't reachable on Low, so the Strip has 12 to 16 well-spaced towers that read as a skyline from the bay.
- **Medium first download (about 14.6 of 15 MB): no change at spawn.** The island's client code is a lazy chunk (`import()`) loaded once the camera is past the high bridge's crest or within 1.5 km of the island; its textures and any props load within range (as the airport's do at 200 m). Shared layout data in the main bundle must stay under **+30 KB compressed**. `perf/slice.spec.ts` gates this as today.
- **No new scene lights** (neon, lamps and pool lights are emissive or decals; `__game.lightKeyChanges` stays 0) and no more than 8 vertex buffers per mesh.

#### Server load

- **Destruction is the real risk.** Chunk count goes with footprint area times height, and room construction already reads about 110 to 120 ms against the 120 ms `rebuilds.test` gate with Isla's 20 buildings. 24 hotels plus 14 towers plus mansions would break it. So **phase 0** makes destruction tables lazy per district (built the first time a player comes within range or anything hits a building there) or otherwise fits under the gate, measured. Towers stay destructible the way towers are today.
- **Heightfield:** one isle field at the 2 m step over about 560 x 3,200 m is about 450k samples (about 2 MB, plus Rapier's copy). Building it with today's per-sample outline tests would be slow, so it needs a distance raster or a segment grid first, kept under the room construction gate, and built once per process (as now).
- **People and traffic:** the island reuses Isla's rule (walkers and cars only within 450 m of a player, cleared past 650 m), per district, inside the existing totals (`TRAFFIC_MAX`). Sleeping beachgoers cost nothing until woken. Police and pursuit routing use the same lanes.
- **Memory:** target under +10 MB on the server, checked with `pnpm perf:server` before and after each phase. Render Starter's 512 MB (about 340 to 400 MB in use at 3 players) is the limit to watch.
- No database or network calls in the tick; nothing per-room at module level.

#### Phases (one PR each, each checked in the game with screenshots on Low and Medium, day and night)

0. **Engine groundwork:** lazy destruction tables per district (or a measured fit under the gate), a fast isle heightfield build, seawall stretches on isle coasts (Isla is beach all round today; the bay side needs bulkheads), and the sea bounds change with the North and South Beach backdrops removed. No visible change except open ocean east of Isla.
1. **Geography:** the new outline, the Atlantic beach and the bay bulkheads, the bank (bay flat and Atlantic shelf), the grid of streets with empty lots, the canal, the map tile and POIs, the far proxy, and Isla's beach dressing moved to the new shore.
2. **Deco District:** Shore Drive hotels, the palm park and beachwalk, Atlantic and Meridian Avenue blocks, the pedestrian street, neon at night.
3. **The beach:** dressing along the whole Atlantic side, lifeguard towers, sleeping beachgoers, the boardwalk.
4. **The Strip:** the towers, their pool decks, the canal mansions and docks.
5. **Bayside and North Point:** the marina, bay walk, docks, sunset bars, the dune park and the fishing pier.
6. **Street life and polish:** walkers, traffic and police across the island, the perf positions in the perf check, and a realism pass.

#### Tests

- **Vitest (shared):** the channel test, the vessel sweep and the keys' and Sawgrass's clearance tests still pass; the island is at least 1.5 km from the channel's east edge; every building stands 15 m inland of the coast and clear of every road by its rule; the beach is unbroken along the Atlantic side; every street end is a T and every lane is routable from the highway; the boardwalk is walkable both ways with no step over the walker's limit; `inBay` and `seaWalls()` agree with the new bounds.
- **Server:** room construction under the rebuilds gate; tick and memory with the island populated (`pnpm perf:server`).
- **Perf:** Low and Medium at spawn unchanged within noise; the new island positions within budget; Medium's first download still under 15 MB.
- **Screenshots (the quality rule):** the island from the high bridge's crest, Shore Drive by day and by night, the beach from the water, the boardwalk, the Strip from the bay, the marina, and the map.

#### Open questions for the owner

1. **Extend Isla (recommended) or a separate island?** This plan extends Isla.
2. **Length.** 3.15 km as drawn. It can grow north later: the sea's north wall moves, nothing else.
3. **Removing the North Beach and South Beach backdrops** so the Atlantic side is open ocean. Recommended.
4. **District and street names** (South Pointe, Deco District, The Strip, North Point, Shore Drive, Atlantic Avenue, Meridian Avenue, Bay Road) are working names.

### Port the brother's airport, Mudshark Tunnel, Cayo Pilar and Fort Boomer (spec only: not built until the owner says go; decisions recorded)

The owner's ask (2026-12-09): take everything the brother built at the airport and put it on our airport island, add his Mudshark Tunnel to the airport, and change our bridge so his homeless camp under the underpass, his bank, the protests and the fort fit. Then: "you can also include the whole island just north of the airport". The owner will polish these pieces afterwards. Diagram: [`docs/brother-port.svg`](brother-port.svg).

**Source.** The brother's fork is `github.com/Nobyar/Video-Game`. Its `main` was reset to ours at #758 (2026-12-05, the crossing's phase 5) and has 228 commits since; ours has 305. Pin the port to his commit `fca96018` (2026-12-08) so later work on his side doesn't move the target. His own write-up is `docs/FORK-ROADMAP.md` in the fork (lines B, E and F are the parts asked for here). His code is read and re-applied by hand, file by file, with the brother's OK (neither repo has a licence file): no `git merge` of the fork (his highway, Isla Larga and CI changes conflict with ours throughout, see "Not ported").

#### What he built that we port

| Piece | His files (shared / server / client) | What it is |
| --- | --- | --- |
| Airport origin | `world/isla-larga.ts` (`AIRPORT_ORIGIN`) | Every airport feature placed from one point (x 160, z 240). Port this first; it is what makes the rest drop in. |
| Control tower | `world/airport-tower.ts`, `airport-tower-view.ts` | 8 m concrete shaft on a 20 x 14 m base, glazed eight-sided cab at 30 m, mast to 44 m. A stair inside the shaft climbs to the cab. |
| Airline hangars | `world/airport-hangars.ts`, `airport-hangars-view.ts`, `world/building-ladders.ts`, `shared/ledge.ts` | Four 64 x 36 m sheds sized for a 737 (doors 44 x 13.5 m): Shiett Airlines, Deport Air, Divided Airlines, Unamerican Airlines, each with an invented mark. Ladders onto walkable roofs. |
| Terminal | `world/airport-terminal.ts`, `airport-terminal-view.ts`, `airport-terminal-boards.ts` | Passenger hall with sliding glass doors, check-in desks and kiosks, shops (Bayside Coffee, News & Gifts), seat rows, lit departures and check-in boards, airside doors to a gate stand, a ladder up the north wall onto the roof. |
| Airfield lights | `airport-lights-view.ts` | Runway edge and taxiway lights, PAPIs, windsock, taxiway paint. Emissive meshes only (no real lights, so the light pool is safe). |
| Car park and planting | `world/airport-car-park.ts`, `airport-car-park-view.ts` | Bays with five parked real cars, a bus lane, a hedged bed and planters. |
| Shuttle buses | `shared/bus.ts`, `armor-view.ts` (our CC BY bus model in place of his `bus-model.ts`) | Two drivable buses (`VehicleModel.Bus`), eleven passenger seats. |
| Baggage trucks | `shared/baggage-truck.ts`, `server/baggage.ts`, `baggage-truck-model.ts`, `baggage-drops-view.ts` | Drivable tugs whose suitcases fall off on hard swerves, crashes or tipping, lie where they land, and reload at the stand. |
| Ground service vehicles | `world/airport-ground-vehicles.ts`, `airport-ground-vehicles-view.ts` | Parked at the gate stand and a hangar. |
| Apron road underpass | `APRON_UNDERPASS` in `world/mudshark-tunnel.ts` | The apron road dips under the apron in front of the hangars so aircraft taxi over it. Built from the tunnel's bore kit, so it lands with or after the tunnel. |
| Private jet centre | `world/private-aviation.ts` | Bayside Jet Center apron, five stands and a taxiway link, south of the runway, north of z 420. |
| Mudshark Tunnel | `world/mudshark-tunnel.ts`, `tunnel-view.ts`, `server/traffic.ts` (`tunnelTraffic`), `shared/physics.ts` (`tunnelDryAt`) | Twin one-lane bores from street 61 at avenue 32 (x 37), east onto a made portal island, down a 7 % cut, under the bay along x 182 with the road 15 m under the water, under the airport's west end, and up a cut on the island's south side (z 435) onto a kerb road. Green "Mudshark Tunnel" signs over both portals, a dry volume inside (no swimming or underwater view), 45 mph, traffic made under the roof only for a player near a portal. |
| Cayo Pilar | `world/cayo-pilar.ts`, `world/pilar-ramps.ts`, `world/isla-highway.ts` (deck over it), `block-view.ts` | The island under the middle of the highway, about 25 ha (x 305..985, z -250..320), a 9-avenue grid; the end streets and the middle avenue (x 646) pass under the deck as `underpass` roads; a diamond interchange at x 646; the airport drawbridge leaves from its south shore. |
| The camp under the highway | `world/pilar-camp.ts`, `world/pilar-camp-people.ts`, `server/pilar-camp-people.ts`, `server/marked-crowd.ts`, `pilar-camp-view.ts`, `worn.ts` | About 75 tents and tarp lean-tos round burning oil drums, mattresses, sofas, carts, pallets, trash, abandoned cars (traffic models, glass gone, flat tyres) between the piers; about forty residents in faded, dirt-marked clothes and nine tied dogs. Sent only to players within 150 m; anyone killed is replaced out of sight. |
| Ephue Bank | `shared/bank/sites.ts`, `server/bank.ts`, `net/bank-codec.ts`, `bank-building.ts` | A second robbable branch of the same walk-in bank and heist, on avenue 500 west of the middle. Bank messages gain a `site` byte. Its walls are solid (not destructible) for now. |
| Bank protest | `world/ephue-protest.ts`, `server/protest.ts`, `protest-placards.ts` | Sixteen protesters in two rows either side of the bank doors with anti-bank placards ("BANKS ROB US FIRST", "CANCEL THE DEBT"). Posted pedestrians: they cower and can be hurt like anyone. |
| March | `world/pilar-march.ts`, `server/pilar-march.ts`, `pilar-march-view.ts` | A column of 30 marchers walking the roadway round the block between avenues 715 and 790, stopping traffic. Not ported as built (owner decision 4). |
| Boomer Key and Fort Boomer | `world/fort-island.ts`, `world/fort-boomer.ts`, `world/fort-furniture.ts`, `world/fort-guns.ts`, `server/fort-guns.ts`, `net/fort-gun-codec.ts`, `fort-view.ts`, `fort-gun-prompt.ts` | On his side an island just east of the mainland's north street on a 90 m bascule; here the fort moves onto a headland on Cayo Pilar's north-west side and Boomer Key is dropped (below). A five-sided brick star fort with a swimmable moat, two floors of casemates with stairs to the gun deck, furnished (guns, bunks, powder, lanterns), and 20 cannons a player can man, aim and fire (`RocketKind.Cannonball`). |

#### The whole island north of the airport: all of Cayo Pilar, trimmed at one corner (owner's choice)

The island just north of the airport is Cayo Pilar. The camp, Ephue Bank and both protests stand on it, so they can't come without it. Two ways to have it:

| | **A. All of Cayo Pilar (recommended)** | B. Only a strip under the highway |
| --- | --- | --- |
| Size | About 25 ha, his grid, trimmed back about 60 m at its north-east corner | About 8 ha: the camp's strip, the bank block and the diamond |
| Airport link | The drawbridge leaves from Pilar's south shore street, as in his fork; the stub landing goes | Our landing stub stays and a road must join it to the strip |
| Cost | More ground, streets and buildings in the spawn view (see Performance) | Cheaper, but the march's block and his south-east lobe go |
| Looks | Needs buildings, or it is empty streets round a camp: port his unmerged `pilar-buildings` branch (houses, shops, towers) with it | Less to fill |

**It doesn't touch North Point or The Strip.** Cayo Pilar is at x 305..985, by the mainland; North Point and The Strip are on Isla Larga's north extension, 3.6 km east (x 4520..5040). The only neighbours it meets are ours from the same corner of the bay:

- **Palm Cay** (x 925..1368, z -161..-465): Pilar's north-east corner, as drawn, comes within about 50 m of Palm Cay's south-west point and onto its shallows. Pull the north shore east of x 760 back so the two coasts keep 100 m of water (the diagram's yellow line). A test checks the gap.
- **Our trumpet interchange and the airport landing**: removed (next section).
- **The debris-field dive site**: his outline already keeps 48 m off it, unchanged on our side.

His Isla Larga city (resorts, boardwalk casinos, marina, stage, storm drain and more, FORK-ROADMAP line A) is **not** part of this port: he built it on his own moved island, which would land on our town and the barrier island. If the owner later wants pieces of it for our south slices (the Deco District and South Pointe), each is re-fitted there as its own job.

#### What changes on our bridge

The brother cut his crossing to a quarter and put Isla Larga 1.1 km out. **We keep ours**: the 4.55 km crossing, the cable-stayed span over the cruise channel, Isla Larga at x 4593 and everything on it. What changes is only the first kilometre east of the mainland.

1. **The trumpet goes.** The four airport ramps, the loop (centre x 615, z -110), the outer connector, the junctions and EXIT signs for them, and the landing stub (`AIRPORT_LANDING`). Cayo Pilar's streets now reach the drawbridge. The carriageway and junction code in `airport-interchange.ts` that the new ramps reuse stays.
2. **The deck held low over Cayo Pilar.** Today the road climbs 2.9 % from the mainland, so over Pilar's end streets it is at +8.6 (x 362) and +26 (x 930), with the soffit at +6 and +24: a sloping roof that is too low at one end for a street and too high at the other for the ramps (the east ramps would be 9 to 11 %). Instead the road rises to about +12 by Pilar's west shore and stays there to its east shore (x 340..985), a 9.4 m soffit over the whole camp, close to the brother's +10.
3. **Then a steeper climb to the high bridge.** From about x 1000 the road has 1,400 m to reach the channel (x 2400) instead of 2,300 m. The owner chose B2 (decision 1):
   - **B2, chosen: lower the crest from +85 to +75** and climb about 4.8 %, close to today's 4.5 %. The soffit over the channel drops from 80.9 m to about 71 m, still over nearly every cruise ship's air draft. The pylons, stays and anchor piers move down 10 m with the deck; nothing moves sideways.
   - B1 (not chosen): keep +85 and climb about 5.8 %, the steepest a freeway gets in mountains.
4. **A diamond at x 646 in place of the trumpet**, his layout but built with our parallel-type `RampJunction`s from #805 (taper, auxiliary lane, gore, nose, crash cushion, EXIT signs) instead of his openings in the barrier. One-lane ramps on their own girders beside the deck, down about 12 m at under 7 % to two short ramp streets across the middle avenue. All four movements (on and off, both ways), so Pilar, the airport and Isla Larga all reach each other.
5. **Piers on ground.** Our approach piers stand every 60 m (x 310, 400..640, 730, 790..970) with the 90 m span (640..730) now over the middle avenue. Where a pier stands on Pilar's ground it gets its footing and collider (`pierBoxes` from #770 already gives them collision). His camp's tents and cars are laid out against his own pier spacing and are re-fitted to ours.
6. **Our two carriageways stay as they are** (24.2 m, a closed 1.2 m median, 1.1 m parapets). His one 30.1 m deck with sidewalks and jumpable 0.8 m barriers is not ported.
7. **Map, routes and signs**: the route graph loses the trumpet and gains the diamond, Pilar's grid and the tunnel; the airport's map note becomes "Exit 1 to Cayo Pilar, then the drawbridge" or "the Mudshark Tunnel from street 61".
8. **Boomer Key goes; the fort moves onto Cayo Pilar** (see "Where Fort Boomer goes"), so no island's shelf runs under the highway at x 157..204, and his `physics.slopeAt` fix for that isn't needed.

#### Where Fort Boomer goes: Cayo Pilar's north-west headland (owner's choice, 2026-12-10)

The owner asked to move Boomer Key off the mainland's north street, with the cannons still in range of something worth blowing up, and settled on **the north-west side of Cayo Pilar** (after first picking north-west of Lantern Point). His fort is built from its own centre, so it moves as a unit; his Boomer Key island and its bascule from the north street are dropped. His cannonballs reach about 400 m at full elevation (`CANNONBALL_SPEED` 85 m/s). Real smoothbore fort guns reached well over a kilometre, so **raise it to about 105 m/s, about 600 m**: from here that puts the city's skyline in range.

**Where.** Pilar's north-west shore is too narrow for a 130 m star fort with its moat, so Pilar's coast grows a **headland north-west of its far north street, with the fort's centre at about (460, -250)** (the fort spans about x 395..525, z -315..-185). The headland replaces the bulge at the start of his north shore (his corners (455, -170), (490, -235), (540, -250)), and a road comes north to the fort's gate on avenue 500's line from the far north street (z -165), so the fort is reachable by car, unlike his Boomer Key's single bascule. It fits:

- **The camp and the bridge:** the highway deck's north edge is at z -21, about 165 m south of the fort's outer works; the camp, the diamond and the frontage streets are untouched.
- **Pilar's streets:** the far north street (z -165) stays; the fort keeps 20 m of moat and glacis clear of it.
- **The debris-field dive site** (`DEBRIS_SITE`, about (292, -205), 70 m radius): about 40 m between its edge and the fort's west bastion. His outline kept 48 m off it; the build keeps at least that, by nudging the fort north-east if needed.
- **Palm Cay** (west point about (925, -418)): about 490 m away, nowhere near.
- **The airport approach:** the drawbridge and the airport are on Pilar's south side, 400+ m away.
- **Sea life:** Pilar is already left out of sea life's seeding lands, and the headland is part of it.

**What the cannons reach (at about 600 m):**

| Target | Distance | What happens |
| --- | --- | --- |
| The highway, the diamond ramps and Pilar's own streets | 180 to 400 m | Traffic wrecks; the deck itself doesn't break. Cayo Pilar's camp and Ephue Bank (about 290 m) are in range too: Ephue's walls are solid for now, so rounds only burst on them. |
| Harbor Key: the Deco hotels, the market, Biscayne Mutual bank | 445 to 485 m | Destructible: holes, fires and collapses, the bank included. |
| Lantern Point: the service building, Caffè Lanterna, Palazzo Mare, Casa Luma | 430 to 525 m | Destructible, the two mansions included. |
| The mainland's bayfront towers: 810 Brickell, Hotel Maravela, towers C1, C2, W1, W2, Biscayne Tower | 500 to 575 m | Destructible towers that lose storeys and can topple into their neighbours (docs/DESTRUCTION.md). The fort can bring down a skyline. |
| The airport's tower, terminal and hangars | 515 to 575 m | At the edge of range (their destructibility depends on what the airport port builds). |
| The debris-field dive site, the bay and the channel to Palm Cay | 0 to 600 m | Police boats, rentals, players' jet skis. |

Everything destructible rebuilds 10 minutes after its last damage, as today. The base (695 m) and the destroyer are out of range.

**Cost.** About 520 m from the spawn, so it is in the spawn view, like the rest of Pilar. Its view gets a range and a coarse Low proxy (the star's walls as one low mesh), and the cannons' barrels stay one instanced mesh, as on his side.

**Gameplay check.** From here one player can reach a lot of the city. If that turns out to be too much in play, the knobs are the range (600 m) and the reload (4 s on his side), not the location.

#### Clashes to resolve in code (both forks changed the same lists)

- **Protocol**: ours is 134, his 126. Each phase bumps ours once.
- **Message types**: his `FortGuns` is type 70. Free on our `main` today; reserve it in phase 0 so no other PR takes it.
- **Vehicle models**: his `Bus` 14 and `BaggageTruck` 15 collide with our `CoastalGun` 14. Ours become `Bus` 15 and `BaggageTruck` 16.
- **Rocket kinds**: his `Cannonball` follows `Himars`; ours has `NavalShell`, `LandMissile`, `AirMissile`, `Torpedo` there. `Cannonball` goes after `Torpedo`.
- **Vehicle ids**: his airport cars take ids 30 to 34. Check against our Isla parked cars (#990) and the airport's own vehicles (#1000) and give them a free block.
- **Pedestrian ids**: Ephue's people are at `BANK_PED_ID_BASE - 16` (0xefe0), inside our zombie allies' range (0xef00..0xf000). Move them to a block of their own.
- **Look ranges**: his march 64..79, protest 80..95 and camp 96..111 sit under `LUCERO_LOOK` (112). Check the street cast's indices still fit below 64 (we added civilian-36..39 to the cast).
- **Assets**: his `civilian-36.glb` (Rocketbox business-female-01) collides with our `civilian-36.glb` (female-adult-10). Ours stays; his becomes the next free number, with its `CREDITS.md` and `SOURCES.txt` lines and `pnpm assets:credits`.
- **The mainland at street 61**: the Harbor race's route passes the tunnel's mouth at (32, 61), and the promenade cruiser is moored at (36, 78.4). Both stay; the tunnel's portal island is east of x 43.
- **The casino pocket-room zone** (x -112..112, z 125..212): the tunnel runs at x 172..192, 60 m clear.
- **Sea life seeds**: a new land reshuffles manatee groups and seabed outcrops. Port his rule that Pilar and Boomer Key stay out of sea life's seeding lands (`server/marine.ts`), so every animal stays where it is.
- **Zombie spawns**: port his rule that zombie rooms don't spawn waves on Pilar.

#### Not ported

His short bridge and single deck, his moved Isla Larga and its city, Cayo Sereno (his private island), the six-seat sub, his `highway-view.ts` rewrite, map-UI and CI-flake changes (ours has its own). Still unmerged on his side and left for a later go: the jet centre's lounge and private hangar, flyable private jets (marked wip), and a flyable 737-sized airliner in each hangar.

#### Our own airport (#1000)

"Take his airport" replaces ours: the terminal, tower, three hangars, apron vehicles, airfield lights and `client/airport-view.ts` built in #1000 go, with their colliders in `shared/world/airport.ts`. **Exception, the owner's choice** (decision 3): keep our parked aircraft, the real CC BY models (ATR 72, business jets, Cessnas) that load within 200 m, on his stands and the jet centre. His side has no parked aircraft except the unmerged code-built airliner.

#### Performance (no budget is raised)

Unlike the barrier island, all of this is close to the spawn: Boomer Key is 130 to 220 m away, Cayo Pilar 300 m to 1 km, the airport 250 to 800 m. It is in the spawn view, the budget that is already tight (Low under 800k triangles and 300 draws, main kept under 270; Medium's first download 15 MB with little headroom).

- **Measure first.** Phase 0 records Low triangles and draws at the perf spawn and Medium's first download on `main`, and every phase reports against them in its PR.
- **Distance ranges on everything.** His views already draw one mesh per 120 m stretch of camp and hide each airport building, the car park and the fort past the draw distance. Keep that, and on Low add one coarse proxy per site (a few hundred triangles each for the fort's star, the hangar row, the terminal, the camp strip) for beyond it, like the airport's flat mesh past 150 m in #1000.
- **Pilar's ground and streets in their own group** with a range, never merged into the city's meshes (his own lesson, and ours from the Strip).
- **Lazy code.** Every new view (airport, tunnel, Pilar, camp, march, fort) is a dynamic `import()` loaded when the camera nears the site, so none of it is in the first download. The new character model loads only near the march.
- **Server.** Camp people, protesters, marchers and tunnel traffic exist only while a player is near (his gates: 150 m for the camp, a portal for the tunnel), like Isla's street life (#990). No per-tick allocation. `perf:server` and `perf:rooms` before and after the people phases; memory is the limit on the 512 MB box.
- **If Low goes over** at spawn, cut on the new sites first (shorter ranges, coarser proxies), never by raising the budget.

#### What looks rough (from reading the code: not run)

The fork wasn't run for this spec. These are what the polish pass should expect, judged from the code:

- **Almost everything is built in code, not from models**: the hangars, terminal, tower, buses, baggage tugs, ground vehicles, tents, the fort, its cannons. Expect the kit look. Under the SOURCE FIRST rule, the buses, tugs, ground vehicles, cannons and the camp's clutter should be swapped for CC0 or CC BY models during polish.
- **Nobody works at the airport**: no travellers, staff, ground crew or planes moving. The terminal's shops and desks are empty.
- **Cayo Pilar has no buildings on his `main`** (his `pilar-buildings` branch adds them): without it the island is a grid of empty streets round the camp.
- **The tunnel's lighting at night** isn't described; check for a black tube.
- **Fort cannonballs burst where they land**, like shells: a muzzle-loader's solid shot doesn't. Fine for play, odd for realism.
- **His Shoreline Stage, casinos and resorts are facades or solid boxes**, which is one more reason not to bring the Isla city as is.

#### Phases (each a PR on CI, a link to the spot, and screenshots at Low and Medium)

0. **Groundwork, nothing visible.** `AIRPORT_ORIGIN` on our airport constants; reserve message type 70, vehicle models 15/16, the rocket kind, id and look blocks; a lands test (100 m of water between coasts, nothing in the pocket-room zone); Low and download baselines.
1. **Airport swap (built, 2026-12-10).** Remove #1000's buildings (keeping the parked aircraft if the owner says so); port the tower with its stair, the four hangars with ladders and roofs, the terminal with its boards and roof ladder, airfield lights, car park and planting with the parked cars, the jet centre's apron. `?at=airport-terminal`.
   As built: his hangars, tower (with its stair), terminal and car park, with real surfaces over his flat colours (the kit's glass in window openings cut through the terminal's walls, concrete on the tower, corrugated steel on the hangars, a tile floor); our airfield lights, runway paint, fence and floodlights kept (his lights view was a subset of ours); our parked aircraft and ground equipment on the jet centre's apron and stands. The building ladders (his `building-ladders.ts` and `ledge.ts` change) come in their own PR, since they touch movement. `?at=airport-terminal`, `?at=airport-hangars`, `?at=airport-tower`, `?at=jet-center`.
2. **Mudshark Tunnel (built, 2026-12-10).** Route, road, cuts and dry volume; portal island; tube, signs and lighting; traffic through it. Then the apron road underpass on the same kit. `?at=mudshark`.
   As built: his tunnel (fork commits b8e36856 to bb2f6f66) on our map: the portal island off street 61, the bores along x 182 under the bay, the airport cut and kerb road on the south shore, the apron road's underpass loop, the forecourt road carried south to the kerb road, traffic made under the roof for a player at a portal. Changed from his: the bores' barriers are drawn by the tunnel itself in its own concrete (our highway view put barnacle-and-algae growth on them below the waterline, and lamp posts through the roof), the left edge line is yellow, the walls are clad in pale panels under the roof, and the bay's sea life keeps its seeded homes (a home the portal island now covers is drawn again on a side generator, as he did for Boomer Key). Boomer Key is not ported (the fort goes on Cayo Pilar, phase 8). `?at=mudshark`, `?at=mudshark-airport`, `?at=apron-underpass`.
3. **Airport vehicles (built, 2026-12-10).** Drivable shuttle buses, baggage tugs with falling suitcases, parked ground service vehicles.
   As built: his buses and baggage trucks on the car path (`VehicleModel.Bus` 15, `BaggageTruck` 16, protocol 135 for the trucks' `bags` byte), his suitcase drops and reload at the gate stand. The bus is drawn from a real CC BY model (the RoAZ-5236 city bus, `airport/shuttle-bus`, his code-built bus dropped; the shape is now 2.72 m tall on two axles to match it). No CC baggage truck exists, so his code-built truck stays, reworked with rounded panels, a grille, wheel arches, a barred headboard, mirrors and better suitcases; it drives on the pickup's engine voice. His parked ground vehicles are not ported: our real tug, cart and fuel truck models stay on the apron. `?at=airport-buses`, `?at=baggage-trucks`.
4. **Bridge and Cayo Pilar.** Remove the trumpet and landing; the new profile (held at +12 over Pilar, then the climb and crest the owner picks); Pilar's trimmed outline, beaches and grid; underpass roads; the diamond on #805 junctions; pier footings; map, routes and signs; Palm Cay gap test. With option A, his `pilar-buildings` houses, shops and towers. `?at=cayo-pilar`.
   As built (buildings to follow in 4c): his island (fork 8fe4a3c1) with the north-east coast trimmed to 100 m from Palm Cay and the south lobe 77 m off the airport; the deck held at +12 from x 340 to 1010, then 4.8 % to a +75 crest (pylons 175 m); the trumpet, its loop and `AIRPORT_LANDING` gone, the drawbridge leaving Pilar's south shore; a diamond on our RampJunction kit, exits and entries swinging down beside the deck to ramp streets either side of the middle avenue (x 616 to 676, z 5.4 and -23.4), signed "Cayo Pilar / Airport / Exit 1"; his frontage, end and avenue streets, the ones under the deck flagged `underpass`; our median-column piers standing off the streets. Pilar's streets front only buildings they run past (`frontsAlong`). Pilar is in reach of the city's spawn, so its own cars and walkers come round players there; island cars and walkers are now picked among streets near a player (so Pilar doesn't thin out Isla Larga's town), and island cars turn on their own random stream (the city's traffic is unchanged). A bluefin pack and the humpbacks' circuit moved off Pilar's shelf, clear of the fort headland to come. `?at=cayo-pilar`, `?at=pilar-diamond`.
5. **The camp (built, 2026-12-10).** Scenery between our piers, then residents and dogs in worn clothes. `?at=pilar-camp`.
   As built: his camp (fork 3961e9b9, d788dfd3) re-fitted to our crossing: camps of tents and tarps round burning oil drums either side of the median column row, abandoned cars between the piers on the median line, trash, litter in the underpass gutters, and the dirt ground cut round every street that crosses the strip (our diamond's ramp streets included). His residents (`CAMP_LOOK` 96..111, free on ours) sit and stand at their marks in worn clothes, nine dogs tied by the tents, sharing `MarkedCrowd` with Club Lucero. Changed from his: the people and dogs are only there while a player is within 210 m of the camp (they go past 270 m); always there, they cost about 5% of the server tick.
6. **Ephue Bank and its protest.** The second bank site and `site` byte, then the sixteen protesters. `?at=ephue-bank`.
   As built: his branch and protest (fork c1b0b254, 98ddee60, 2e62c970): Ephue Bank as a second robbable site of the same walk-in bank (bank messages carry a `site` byte, protocol 137), its staff dressed for work like Biscayne Mutual's, and sixteen protesters with placards either side of the doors (`PROTEST_LOOK` 80..95). Changed from his: the protest is only there while a player is within 210 m (gone past 270 m, sent within 150 m), like the camp. Ephue's staff ids stay at 0xefe0; instead the zombie game's officers now stop at 0xef80, clear of both banks' staff and the smuggling buyer (a test holds it). `?at=ephue-bank`.
7. **A local march** on his march code: a mixed crowd, no real movement's name (owner decision 4).
   As built: his march code (fork 0f5b6bdc, 6f6dd336): thirty marchers in rows of five walking the roadway round the block between avenues 715 and 790, the frontage street and the south street, at a slow 0.95 m/s; cars stop and two queue behind it (`Traffic.spawnLocal`, counted apart from the city's and the isles' cars); frightened, they get down and the march halts; a killed marcher is replaced a minute later out of sight. Changed from his: the marchers are the street's own cast (a mixed crowd, styled like anyone on the street, only bodies the tier holds), the placards are about rents and evictions (FAIR RENT NOW, HOMES NOT HOTELS, STOP THE EVICTIONS...) and the banner reads CAYO PILAR TENANTS; his extra body model is not ported. Out while a player is within 290 m (his 400), gone past 350 m, sent within 230 m. Looks 64..79. `?at=pilar-march`.
8. **Fort Boomer on Cayo Pilar's north-west headland** ("Where Fort Boomer goes"), after phase 4 (it needs Pilar's land). The headland and its road, the fort and moat, casemates and stairs, furniture, then the manned cannons at about 600 m range. It can run beside phases 5 to 7. `?at=fort-boomer`.
   As built (8a, the fort; furniture and cannons follow): his star fort, bastions, swimmable moat and two floors of casemates with the stair to the gun deck (fork 2beed375, a310aa1e). His fort is smaller than planned (about 62 m across, the moat 31 m from the middle), so its centre is at (500, -240), due north of avenue 500's end: the avenue runs on north from the far north street to a turning circle across the moat from the gate. Cayo Pilar's coast grows a headland round it (new coast edges keyed apart, so the rest of the coast keeps its wander); Pilar's houses keep off the headland. The moat is a 0.5 m heightfield of its own laid over the island's 2 m one (his whole island at 1 m would be 500,000 cells on Pilar). A marlin and the humpbacks' circuit moved off the headland's shelf. The debris field is 78 m off the headland. `?at=fort-boomer`.

   As built (8b and 8c): his casemate and gun-deck furniture (bunks, casks, crates, shot stacks; fork 12e75158) and his mannable cannons (fork ba2a2062): Use behind a gun to man it, aim and fire; a cannonball arcs like a mortar shell and bursts with the mortar's power. Changed from his: the shot leaves at 105 m/s instead of 85, for about 600 m of reach at full elevation, enough for the highway, the camp and Ephue Bank, Harbor Key's hotels and bank, Lantern Point's mansions and the mainland bayfront towers. The cannonball is the rocket kind after the torpedo, the guns' message is type 70, protocol 138. `?at=fort-cannon`.

Later, each on its own go: the jet centre's lounge and hangar, flyable private jets, flyable airliners, airport staff and travellers.

#### Owner decisions

1. **Bridge climb (2026-12-09): crest lowered to +75, about a 4.8 % climb** after Cayo Pilar (B2).
2. **Cayo Pilar (2026-12-10): all of it**, trimmed for Palm Cay, with his `pilar-buildings` houses, shops and towers (option A).
3. **Our airport's parked aircraft (2026-12-10): kept.** The real ATR 72, business jets and Cessnas from #1000 stand on his stands and the jet centre; everything else from #1000 goes.
4. **The march (2026-12-10): not ported as built.** Phase 7 reuses his march code for a mixed crowd of local people with no real movement's name or banner (tenants marching for Cayo Pilar). The bank protest is ported as built.
5. **Source (2026-12-10): pinned to his commit `fca96018`** (2026-12-08). Anything newer on his side is a separate request.
6. **Fort Boomer's place (2026-12-10): a headland on Cayo Pilar's north-west side**, centre about (460, -250), reached by road, cannons raised to about 600 m (see "Where Fort Boomer goes"). It replaces the owner's first pick, north-west of Lantern Point.

Still spec only: nothing is built until the owner says go.

### Real Miami at 1:1, a separate area north of the map (spec only: not built until the owner says go)

The owner's ask (2026-12-10): build real South Beach (5th to 17th Street) and the Brickell/Downtown riverfront at 1:1 from the research packet pinned at commit `7bc65fb` (`docs/miami-recreation/data/` on that commit), as a brand-new area that doesn't mix with the existing map. **Full spec: [docs/MIAMI-ISLAND.md](MIAMI-ISLAND.md)**, plan image [docs/miami-island.svg](miami-island.svg).

- **Where (changed 2026-12-11):** north of the original world, Ocean Drive and 5th Street at world (4500, −8188), so South Beach's Atlantic beach lines up above the barrier island's and Miami can keep growing north (Wynwood, the Design District, later Fort Lauderdale by cut segments: [docs/miami/NORTH.md](miami/NORTH.md)). About 3.8 km of open sea from North Point, no road link. Sea: `MIAMI_SEA` x −3600..5360, z −10388..−4788, plus a channel x 560..5360, z −4788..−3300 opening the wetland annex's north wall. The first position was south of the map at (4500, 4100).
- **Size:** about 9 x 5.6 km with the bay, bigger than the current world; South Beach 1.95 km north to south, Brickell/Downtown 2.6 x 4.9 km.
- **Getting there:** lobby "Start in Miami", ferries as fast travel from Isla Larga and the city, or by boat and air.
- **Rights:** county-derived geometry never ships (the repo is public and main deploys). Footprints and streets from Overture/OSM (ODbL), heights measured from NOAA 2021 LiDAR (CC0), shoreline NOAA CUSP. Every estimate and appearance choice is traceable in `docs/miami/approximations.md`; appearance (Waldorf, Cipriani, Baccarat finished; cranes at Okan, 1428 Brickell, Mercedes-Benz Places) is stored apart from the 2026 status.
- **Budgets:** never raised. A lazy server zone (built when a player comes within 1.5 km, freed after they leave) and a lazy client chunk keep idle rooms, spawn and Medium's first download unchanged.
- **Phases:** MI0 data pipeline, MI1 world frame/sea/lazy zone, MI2 lazy destruction, MI3 geography and true-scale blockout (owner review 1), MI4 crossings, MI5 Deco kit and four hero hotels (review 2), MI6 Ocean Drive and Collins, MI7 South Beach fabric, MI8 tower kit and hero towers (review 3), MI9 skyline stages, MI10 Brickell/Downtown fabric, MI11 horizon, MI12 travel and city life, MI13 nightlife and crowds, MI14 beach life and polish. Build order after the 2026-12-11 audit: [docs/miami/ROADMAP.md](miami/ROADMAP.md).
- **Supersedes** the Deco District slice's location on Isla Larga (above); recommends closing #1184.
- Epic #1207, phase issues #1192 to #1206.

### Warship: a guided-missile destroyer (owner said go 2026-12-05; being built in phases)

The owner asked on 2026-12-05: "Are we going to be able to add battleships now?" Yes. The sea now runs 4.6 km east to Isla Larga, and the cruise channel under the high bridge (x 2400..2600) is held at least 15 m deep and 80.9 m clear, so a warship has room to sail, turn and pass the bridge.

**The owner's pick (2026-12-05).** Of the four downloaded models, the owner picked the Arleigh Burke Flight III destroyer (USS Jack H. Lucas, DDG-125): "As long as it has a big cannon and anti-aircraft guns, I think we're in good shape. Helipad, I guess, would be nice but not required. I guess we should be able to launch missiles from it too."
- So this spec is **one destroyer**, with its 5-inch gun, anti-aircraft guns, vertical-launch missiles, torpedo tubes and a helipad.
- An Iowa-class battleship is kept as a possible later addition (see the end of this section).
- Nothing here is built until the owner says go.

**Standing rule (owner, 2026-12-05): download, don't build.** Every model, sound and piece of code below is an existing open-source or Creative Commons asset named with its licence and URL. We author only the glue (handling, seats, netcode) and anything no one has published. Each asset goes in `CREDITS.md` and `pnpm assets:credits`.

#### What the player gets

- **The destroyer (working name *Calloway*; the model is DDG-125, 154 m).**
  - It lies at anchor east of the channel and south of the highway, about (3300, 300), bow west.
  - Phase 1 confirms the anchorage against the seabed: the hull, keel and a 250 m swing circle must be in deep water, outside the channel strip.
- **One per Free Roam room** (a `Room` option `warships`, default 1).
  - It's free to take, like the military base's vehicles.
  - It respawns at its anchorage 10 minutes after it sinks (the building rebuild timer), or 5 minutes after it's abandoned away from its anchorage.
- **Not an aircraft carrier.** A carrier was advised against earlier, because of its size. The destroyer's helipad takes one helicopter (see "Helipad and walking the deck").

#### Seats and crew stations

Seats go through the existing vehicle seat path (`shared/seats.ts`), picked with the number keys like the Black Hawk (PR #464). The seat count comes from the ship, never from a player count. Every station that has a gun aims with the mouse and the camera, as the tank and the Black Hawk door guns do.

| Seat | Station | What it does |
| --- | --- | --- |
| 1 | Helm (bridge) | Engine telegraph, rudder, horn, searchlight. |
| 2 | 5-inch gun (the big cannon) | The Mk 45 on the foredeck. The gunner aims with the camera, within the gun's real arc: it can't fire through the superstructure aft. A rangefinder view shows the range, and a landing marker shows the fall of shot (the mortar's marker, PR #494). |
| 3 | Missiles and torpedoes (the combat information centre, under armour) | Two missile kinds from the vertical launch cells, and torpedoes from the Mk 32 tubes. Switch between them with the weapon-cycle control. All three are described under "Weapons". |
| 4 | Phalanx (anti-aircraft) | The 20 mm Gatling aft of the hangar, with tracers. It hits aircraft, drones, boats and people, and shoots down incoming rockets and missiles: a rocket or missile crossing the stream has a set chance per tick to burst early. |
| 5, 6 | 25 mm chain guns, port and starboard | The Mk 38 mounts amidships: slower, harder-hitting rounds than the Phalanx, against boats, helicopters and people on shore. |
| 7, 8 | Riders on the bridge wings | Standing at the rail. They can use window weapons (the drive-by set) and are exposed to fire. |

- **Getting aboard.**
  - From the water: an accommodation ladder hangs on the starboard quarter. Swim to its foot and press the interact control to climb it onto the deck.
  - From a boat: bring the boat alongside within 4 m of the ladder.
  - From the deck: walk to a station and press the interact control to take the nearest free seat.
  - Leaving a seat puts you on deck beside it. If the ship is under way, leaving puts you in the water off the quarter instead, because walking on a moving deck isn't in the first build (see the open questions).

**Controls.**

| Station | Desktop | Phone |
| --- | --- | --- |
| Helm | W and S step the engine telegraph (Back full, Back half, Stop, Ahead slow, Ahead half, Ahead full, Flank) and it stays where you leave it. A and D move the rudder, which holds its angle; to centre it, tap the opposite key past amidships. The car horn key sounds the horn. The light key works the searchlight. The camera orbits. | The left floating joystick: a flick up or down steps the telegraph, and left or right holds the rudder. Buttons: HORN, LIGHT, SEAT, EXIT. Drag the right half to orbit the camera. |
| 5-inch, Phalanx, 25 mm | The mouse aims. Click fires; hold for a sustained burst. Right-click toggles the rangefinder or scope view. | Drag the right half to aim. Buttons: FIRE, ZOOM (the sniper's scope button), SEAT, EXIT. |
| Missiles and torpedoes | Land attack: click the map or the view to place a target, then fire. Anti-air: hold the aim on an aircraft until the lock tone, then fire (the Stinger's lock, PR #414). Torpedo: aim at a boat or submarine and fire; it homes once it's close. The weapon-cycle control switches between the three. | Tap the target, then FIRE. A MSL button cycles land attack, anti-air and torpedo. Anti-air locks when the aim stays on the aircraft. |
| Riders | As a car passenger. | As a car passenger. |

- **Prompts and seats:** every prompt goes through `input-hints.ts` (`pressHint` and the rest), never a raw key name. SEAT on a phone cycles through the free stations, and the seat panel (`seat-hud.ts`) lists them on desktop.
- **The helm's HUD** shows a telegraph dial, the rudder angle, speed in knots and the depth under the keel. The depth readout turns amber under 3 m and red under 1 m.

#### Weapons, damage to the world, and the HIMARS rule

The weapons must be fun without letting one player erase the city from across the sea. The owner's HIMARS rule (DESTRUCTION.md, decision 6) is the precedent. Note that a real 5-inch shell is far smaller than a HIMARS rocket's warhead, so the 5-inch gun hits like a tank shell. The missiles are the ship's heavy hitters.

| Weapon | Range | Flight | Blast | Rate and supply |
| --- | --- | --- | --- | --- |
| 5-inch gun | 2 km | Flat and fast, like the tank's shell, with a slight lob at long range | 1.5 times the tank shell's | One round every 3 s. The loader drum holds 20 rounds and takes 20 s to refill, as the real Mk 45 does. Unlimited drums. |
| Land attack missile (Tomahawk-like) | 2.5 km | Boosts straight up out of its cell, turns over, then flies low (30 m) to the target. It is visible and loud, and the Phalanx or a Stinger can shoot it down. | One HIMARS rocket's (`HIMARS_REACH`, `HIMARS_POWER`, and the delay fuse that guts two storeys under a roof hit, `himarsBurst`) | 4 per sortie, 20 s apart. |
| Anti-air missile (SM-2/ESSM-like) | 3 km | Locks on, then guides to an aircraft, drone, or the other side's missile. The existing flares (`flares.ts`) decoy it, like the Stinger. | The Stinger's | 8 per sortie, 4 s apart. |
| Torpedo (Mk 54-like) | 1.5 km | Drops from the tube on the side facing the target, runs 4 m under the surface at 20 m/s with a faint bubble track, and homes on the nearest hull or submarine in a 40° cone once within 300 m. It can't hit anything on land, and it detonates under a hull or on the seabed. | Breaks the keel of any small boat or the submarine at once (a one-hit kill), and counts as 3 RPGs against a warship. Throws a tall white column of water. | 6 per sortie (two triple tubes), 10 s apart. |
| Phalanx 20 mm | 600 m | Tracer rounds (`gun-rounds.ts`) | Bullets: no building damage | Bursts, with an overheat bar. |
| 25 mm chain guns | 1 km | Tracers, slower fire | Bullets, with small blasts on boats and aircraft. No building damage. | Bursts. |

- **Torpedoes (owner's ask, 2026-12-05).** Real Arleigh Burkes carry two triple Mk 32 torpedo tubes amidships for lightweight anti-submarine torpedoes, so the destroyer gets them: the counter to the player submarine and to speedboats. Battleships never carried them (the Iowa-class had none).
- **One land attack missile makes a big hole but never takes down a whole building**, the HIMARS rocket's rule. A test sweeps every destructible building, as `server/src/himars.test.ts` does.
- **All four missiles on one building** bring down most low-rise buildings, as a HIMARS salvo does now. Then the ship has to re-arm.
- **Re-arming is the brake on a rampage.** Missiles and torpedoes re-arm at the anchorage: stop within 100 m of the buoy for 60 s. So the ship has a rhythm: run in, fire, and go back to re-arm while players chase it.
- **The 5-inch gun can't level the city on its own.** It hits like a tank shell (guns don't break walls; shells and explosives do, at the tank shell's size), and the 20 s drum refill paces it.
- **Protected buildings stay protected:** the casino, the military base, the bridge and every building already marked protected. A hit on them makes a blast and scorch, and nothing breaks.
- **Water hits** throw a white plume, using the existing missile water plunge (PR #419).
- **Glass:** windows within the blast break as they do for any explosion. The casino's glass stays unbreakable.
- **Gunfire never starts fires** (the owner's rule). Building fires start only where the existing blast rules already start them.

**Police and heat.** Police are per player and off by default (P), as now. With police on:
- A shell or missile that lands on land, or a hit on a person or a police unit, sets heat to at least 4 stars. Firing at an empty sea doesn't.
- **Police boats** (RHIBs) come out at 3+ stars and shoot at exposed crew: riders and the 25 mm gunners. The helm, the missile station and the 5-inch and Phalanx mounts are under armour and immune to small arms.
- **The police helicopter** comes at 4+ stars.
- Police can't sink the destroyer, and that's deliberate: the counter to a warship is other players. RPGs, the Apache's rockets, the F-35B's missiles, the HIMARS and C4 on the hull can all sink it.

#### Handling, buoyancy and draft

A new handling model, `shared/warship.ts`, sits beside `boat.ts`, `sub.ts` and `heli.ts`. It's hand-tuned like the rest of our vehicles (the PLAN's stack choice): it is not a rigid-body buoyancy simulation, and it runs the same on the server and in the helm's prediction.

| | Destroyer (Arleigh Burke Flight III) |
| --- | --- |
| Length, beam | 154 m, 20 m |
| Draught (keel, at the sonar dome, under the waterline) | 9.4 m |
| Air draft (highest mast over the waterline) | about 45 m (measured from the model) |
| Top speed (Flank) | 15 m/s (29 kn; the real ship makes 30+ kn) |
| Astern | 6 m/s |
| Zero to full speed | about 40 s |
| Full speed to a stop | about 250 m |
| Turning circle at full speed | about 450 m across |
| Heel in a hard turn | up to 6° |

- **Inertia is the feel.** The telegraph sets the target speed, and the hull gets there slowly. The rudder's bite scales with water flow over it, as in `boat.ts` (`rudder`, `flow`), so a stopped ship barely turns. Bow thrusters turn it slowly on the spot, at about 1°/s, so a player isn't stuck after running aground.
- **Buoyancy is visual only.** The bay's swell is small next to a 154 m hull, so the server keeps the hull level at the waterline. On the client:
  - Heave, pitch and roll come from sampling the water's height (`bay-water` `heightAt`) at eight points along the hull and fitting a plane, then low-passing it hard. It's the same idea as the boats, with a slower response.
  - Trim and heel from speed and turning come from the handling model, as `trim` and `heel` do for boats.
  - Flooding (see damage) adds list and trim on the server. That's the only attitude the server owns, because it changes where the guns point and where the deck is.
- **Open-source code worth reusing:**
  - **Habrador, "Unity Boat physics Tutorial"** (MIT; https://github.com/Habrador/Unity-Boat-physics-Tutorial), from Jacques Kerner's Game Developer article "Water interaction model for boats in video games". It works out the submerged part of each hull triangle, then buoyancy, slamming and resistance forces. We port only its submerged-area and centre-of-buoyancy step, in TypeScript and offline: it bakes a list-and-trim table per flooding state for the sinking model, so nothing runs per tick. Check the repo's LICENSE file before porting.
  - **Tearth, "Real-Ship-Physics"** (Apache-2.0; https://github.com/Tearth/Real-Ship-Physics): a voxel buoyancy prototype in Unity. Read it for reference only.
  - No maintained three.js or Rapier buoyancy library exists: Rapier has no built-in buoyancy, and three.js has only demos. So the glue is ours.
- **Draught against the map.** The ship runs aground wherever the seabed under the bow, midships or stern is shallower than its keel plus 1 m (`seabedY` and `deepSeabedY`, plus the keys bank's and the glade's beds once they're built).
  - **The city shelf** (`FLOOR_DEPTH` 9 m) and the **keys bank** (`cay-bank.ts`, 9 m) both stop it. It grounds about 50 m before the bank's edge, so Palm Cay, Mangrove Key and Turtle Rocks can't be rammed. They can still be shelled, within the rules above.
  - **The planned sawgrass glade** (under 2 m) is far too shallow. Its entry channel must not be dredged deep enough for the destroyer.
  - **The bay inside the causeway and the drawbridge** is shallow too, so the destroyer can't enter it. That keeps it out of the drawbridge's logic.
  - **The cruise channel** (15 m at reserved low water) leaves it 5.6 m under the keel. It is the only way north and south under the highway (next section).
- **Grounding:**
  - Under 2 m/s it's a stop with a scraping groan and no damage.
  - Faster, the hull takes damage scaled by the square of the speed, and the ship stops dead.
  - Astern or the bow thrusters get it off. It is never stuck for good: after 20 s stopped on the bottom with the helm working, the server lets it slide back 10 m into deep water.

#### The Isla Larga bridge

- **The channel span is clear.** It has 80.9 m of air over reserved high water across x 2400..2600, against an air draft of about 45 m, so there's 35 m to spare. Phase 1 adds the hull to the existing reference-vessel sweep test (362 m long, 72 m air draft), which already proves the channel clear.
- **The approaches are not clear.** Their deck is lower (+34.5 at x 1200, rising to the crest), and they stand on hammerhead piers every 60 m. The rule is general rather than a no-go zone:
  - The hull collides with every pier and pylon cuboid (`ViaductIndex`) as a swept oriented box. At 15 m/s the ship moves 0.5 m a tick, so a swept test catches it.
  - Its air draft is tested against the girder's soffit (`HIGHWAY_PROFILE(x) - girderDepth(x)`) wherever its mast passes under the deck.
  - A mast that doesn't clear the soffit hits it. The ship stops with mast damage (the mast model is shown bent, and the ship carries on), and the bridge takes no damage.
- **The bridge itself can't be destroyed by the ship**, as by everything else today. Piers and pylons stop the ship dead: they take no damage, and the hull takes ramming damage.

#### Helipad and walking the deck

- **Walking the deck at anchor.** When the ship is stopped (under 0.3 m/s for 3 s), its deck becomes a static walkable collider set. It's a few dozen cuboids for the decks, the gun house and the superstructure roofs, built from the model's coarse hull. Players can walk around.
- **The helipad** on the stern takes one helicopter while the ship is at anchor: the Black Hawk or the Apache lands on it like the base's helipads.
- **When the ship gets under way:**
  - Anyone on deck who isn't seated moves to the nearest free rider seat, or into the water if every seat is taken.
  - A landed helicopter is carried along, held to the pad with its rotor stopped. Its crew stay in their seats.
  - A helicopter can take off from a moving ship (it leaves the pad with the ship's velocity). Landing on a moving deck is an open question.
- The model's own parked helicopter on the pad is removed in the pipeline, so the pad is free for a real one.

#### Damage and sinking

- **Health, in units players know:** about 15 RPG hits, or 5 HIMARS rockets.
  - C4 on the hull at the waterline counts double, and aircraft missiles count about 3 RPGs each.
  - Bullets do nothing to the hull. The 25 mm guns and Phalanx do nothing to the other warship's hull either (if there's ever a second ship).
  - Ramming small boats crushes them, occupants included, as the tank crushes cars (`crush.ts`). The destroyer takes nothing from a small boat.
- **Three zones** (bow, midships and stern) each track their own damage and flood:
  - Flooding adds trim toward that end and list toward the side that was hit (from the baked table in the buoyancy section).
  - Flooding slows the ship: top speed drops by 40% with two flooded zones.
  - A zone's weapons keep working until it's under.
  - Visible damage: scorch decals and holes at the hit points (client-only, seeded like building debris), smoke from the flooded zones, and fires on deck capped at 4 emitters.
- **Sinking.** At zero health the ship sinks over about 75 s:
  1. It settles by the more-flooded end, lists, and rolls in the last 20 s.
  2. Then it slides under, with an air-burst and spray as it goes.
  3. Everyone aboard is dropped into the water as swimmers at their seat's position. A helicopter on the pad is dropped into the water with its crew.
  4. Nearby boats are pushed away by a surge.
- **The wreck rests on the seabed for 10 minutes** as a temporary dive site: the same LOD1 model with a burnt material, no interiors and coarse collision only. Then it clears, and a fresh ship appears at the anchorage. A wreck in the cruise channel clears in 2 minutes, so the channel never stays blocked.
- **Kill credit and bounties** go to whoever did the most damage, as for vehicles today.

#### Netcode

- **New vehicle model:** `VehicleModel.Destroyer` (12), in the one `VehicleState`.
- **Prediction:** the helm predicts the ship as boats are predicted. Everyone else sees it interpolated. Any position error is blended out over a longer time (1.5 s), because a snap on something that big is very visible.
- **Aim on the wire:** the tank's `turret` and `gun` fields carry the 5-inch gun's aim. The ship adds three more aim pairs (Phalanx and the two 25 mm mounts), written only for model 12. That's about 8 bytes a ship, and no strings (online-ready rule 6). The missile station sends a target point or a lock target id only when it fires, in the fire event.
- **Shells and missiles** use the existing rocket path: the tank's shell kind for the 5-inch, a new `RocketKind` for the land attack missile, and the Stinger's guided kind for the anti-air missile, and a new `RocketKind` for the torpedo, stepped under water with the existing underwater rocket rules (PR #419). The Phalanx and 25 mm guns use the existing gun-round tracers.
- **Distance:** if the snapshot culls vehicles by distance, the warship gets a 3 km radius, because it's visible from that far. Past 600 m it's sent every 4th snapshot.
- **Versioning:** a protocol bump with round-trip tests in `shared/net`.
- **Tests:** a Playwright test with two clients. One takes the helm and sails through the channel; the other rides on the bridge wing and sees the same position and heading with no snapback. Then the second client takes the 5-inch gun and fires, and both see the shell land in the same place. The PR gets the `full-ci` label.

#### Server cost (0.5 CPU Render Starter)

The tick has about 16 ms of CPU, with a mean target under 4 ms. The warship is cheap if it sleeps:

- **At anchor with nobody near, it costs nothing:** no step, and its colliders are static.
- **Under way, it costs about 0.05 ms a tick:**
  - The handling math.
  - Three seabed samples (bow, midships, stern).
  - One swept-box query against the viaduct index.
  - Oriented-box tests against nearby hulls (boats in a 300 m radius, from the existing boat list).
- **Shells and missiles:** a few in flight at once, on the existing rocket step. Their cost is the impacts: each land attack missile costs what a HIMARS rocket impact costs now, and that is already measured. Low cruise flight samples the terrain height once a tick from the layout's analytic ground, not a raycast.
- **Deck colliders:** a few dozen cuboids, created and removed through the room's disposal path when the ship stops and starts (online-ready rule 2).
- **Memory:** under 1 MB per room. The server holds coarse hull boxes, never the model.
- **Measure before merging:** each phase runs `pnpm perf:server` with the ship under way and firing, and records the numbers here. If the mean tick grows by more than 0.2 ms, the phase cuts back before it merges.

#### Assets (downloaded, not authored)

All four models below were downloaded through the Sketchfab API on 2026-12-05 with the owner's `SKETCHFAB_API_TOKEN` (search works without it, downloading needs it). They're saved in the project files under `battleships/candidates/`, with a render of each in `battleships/candidates-sheet.png`. All are CC BY 4.0: credit the author in `CREDITS.md`.

| Use | Model | Author, licence | Triangles, file | Notes |
| --- | --- | --- | --- | --- |
| **The destroyer (owner's pick)** | [USS Jack H. Lucas DDG-125](https://sketchfab.com/3d-models/uss-jack-h-lucas-ddg-125-1c9229b49915454c8ff22605f8cc7b66) | hrd4588, CC BY | 80k, 22 meshes, 11 materials, 11 textures, 10.3 MB GLB | The newest Arleigh Burke (Flight III): the big SPY-6 radar faces, Mk 45 gun, vertical launch cells, Phalanx and helipad are all modelled. Exported at the wrong scale, so scale it to 154 m. Each mesh has 4 vertex attributes. A parked helicopter on the pad is removed. |
| Destroyer, fallback | [1:1 Low poly US Navy DDG-51 USS Arleigh Burke](https://sketchfab.com/3d-models/11-low-poly-us-navy-ddg-51-uss-arleigh-burke-17be09c31c6047e4a5969b68c29eba03) | WTigerTw, CC BY | 49k, 6 meshes, 5 materials, 14 textures, 4.7 MB | The same class, an earlier flight. Made as a game asset (for Cities: Skylines) and at true scale. Its textures are more detailed, so it can donate deck and hull textures if the DDG-125's read flat up close. |
| Battleship, for later | [USS New Jersey BB-62](https://sketchfab.com/3d-models/uss-new-jersey-bb-62-a15fd7f36eda4be28f2b3b6d7ccb10d0) | hrd4588, CC BY | 94k, 6.7 MB | Iowa-class. See "Later: a battleship". |
| Battleship, fallback | [Lowpoly USS Missouri (BB-63)](https://sketchfab.com/3d-models/lowpoly-uss-missouri-bb63-c30eb462b4cb4e2d820f27ece4ecf0c7) | S1Priv, CC BY | 110k, 8.8 MB | |

Rejected models:
- World of Warships rips ("USS Missouri (World of Warships)", "Iowa class battleship world of warships"): their CC BY tag doesn't cover the game's art.
- Non-commercial licences (outpiston's USS Iowa and USS Missouri): NC rules out a paid game.
- Fictional designs (Planetrix23's "Missouri FBX", "Thomas G. Kelley").

**Sounds.** freesound.org itself is blocked from cloud threads, but the LAION Freesound mirror on Hugging Face is readable with range reads (the route used for the tank and F-35B audio, `CREDITS.md`). Each clip below is fetched there if it's in the mirror. If it isn't, the owner downloads it on their computer.

| Sound | Candidate | Licence | Notes |
| --- | --- | --- | --- |
| Ship's horn | ["Ship horn" by inchadney](https://freesound.org/s/157284) | CC BY 4.0 | A real ship's horn in fog. Trim it to one long blast. |
| Ship's horn, alternative | ["Foghorn" by digifishmusic](https://freesound.org/s/276568) | Check on the page | A ship's horn about 200 m off, in a harbour. Its far-field tail suits hearing a warship from shore. |
| 5-inch gunfire, missile launches, torpedo launches | US Navy footage on DVIDS (dvidshub.net) of Mk 45 5-inch firing, vertical launch cell launches and Mk 32 torpedo launches from Arleigh Burke destroyers | Public domain (US federal work) | Genuine recordings of exactly this ship's weapons, and free. DVIDS is blocked from the cloud, so the owner downloads two or three source videos, then a thread cuts and credits the clips. Fallback: the tank cannon's and the rocket launcher's existing recordings, reworked. |
| Shell and missile impacts, water plumes | The existing explosion and missile-plunge sets | Already credited | Reuse. |
| Phalanx | The M61A2 minigun clip by Seidhepriest already in `CREDITS.md` (CC0) | CC0 | The Phalanx is an M61 Gatling, so it's the right gun. |
| 25 mm chain guns | The existing 25 mm clip by qubodup ("Firing 25mm from LAVS during training", CC0, already credited) | CC0 | The Mk 38 fires the same 25 mm round. |
| Engine room, bow wash | Search the LAION mirror for gas turbine or engine room loops and bow wash, CC0 or CC BY | | To be found in phase 3. |

Rejected sounds:
- OpenGameArt's "Tiny naval battle sounds set" (CC0): its sources are disputed in its own comments.
- "Battle at Sea" (CC0): age-of-sail cannon, not modern guns.
- OpenGameArt is also blocked from the cloud.

#### Look and performance (never raise a budget)

- **Realistic, not toy-like.**
  - The real model with 2k KTX2 textures and haze grey paint, weathered.
  - Waterline foam and a bow wave from the existing water hull mask (`water/hull-mask.ts`, so the sea never draws inside the hull), scaled up, and a long white wake.
  - A heat shimmer over the funnels, which reads the frame and so must use `screenOnly()` (repo trap).
  - Muzzle blast: a flash, a pressure ring on the water and a smoke puff. Missile launches: a flash and a white exhaust plume out of the cell hatch.
  - No phase is done until it's checked in the real game with screenshots: from a boat, from the bridge, from shore, from the air, the gun firing and a missile launch.
- **Lazy-loaded, never in the first download.** Medium's first download has about 0.65 MB of headroom, so it's unchanged:
  - The model loads when the camera comes within 2.5 km of the ship.
  - Until then, and past that range, the ship is drawn as a code-built silhouette proxy: about 300 triangles, one draw, the hull and superstructure's outline in grey, squeezed past the far plane like the far islands.
- **LODs** come from the pipeline (`meshoptimizer` simplify and `sloppy-lod.ts`):
  - LOD0: about 40k triangles, within 250 m, on Medium and High only.
  - LOD1: about 10k, to 800 m.
  - LOD2: about 2.5k, to 2.5 km.
  - The proxy past that.
  - Low never draws LOD0. Its worst case near the ship is LOD1 at 10k.
- **Low triangles at spawn (under 800k, already about 719 to 810k and noisy):**
  - From spawn the ship is about 3.3 km away, so it draws as a proxy: about 300 triangles.
  - The far views in `perf/slice.spec.ts` (off the city, the north drop-off, the helicopter over the bay) see it at LOD2, at most about 2.5k.
  - Phase 2 re-runs every Low view with the ship placed. If the total goes past the budget, the matching cut comes from the ship's own LODs (shorter ranges on Low), never from raising the budget.
- **Draw calls:**
  - Each LOD is merged per material to 4 or fewer materials (hull, deck, superstructure, emissive).
  - The two 25 mm mounts are one instanced mesh.
  - About 5 Low draws up close and 1 far, with one merged position-only shadow proxy (`shadow-casters.ts`).
  - The draw report must stay under 270 at the perf spawn.
- **WebGPU's 8-vertex-buffer limit:** every merged mesh keeps position, normal and uv (plus tangent only if a normal map needs it). The DDG-125's meshes have 4 attributes now. The new meshes are added to the existing test that counts vertex buffers. WebGL hides this bug, so cloud screenshots won't catch it.
- **The fixed light pool:** no lights join the scene. Running lights, the searchlight lens, muzzle flashes and missile plumes are emissive meshes and additive cones, like `car-lights.ts`. On High, the ship's searchlight may take the one pooled spot when it's the nearest, as the nearest car's headlight does. `__game.lightKeyChanges` stays 0.
- **Memory:** the ship's textures as KTX2 come to about 12 MB of GPU memory when loaded, against Medium's 600 MB. Everything unloads with its cell and on leaving the room (client systems belong to the world session).

#### Phases (each its own PR, merged on CI)

**Build status.**
- Phase 1 (it sails) is built: `shared/warship.ts` (telegraph lever in `pitchRate`, sub-grid speed carry in `rollRate`, rudder in `steer`), `VehicleModel.Destroyer` 12 on the boat path, ids from `WARSHIP_ID_BASE` (96: under the traffic's 100, which traffic clears once abandoned), Room option `warships` (server env `WARSHIPS`, default 1 since phase 2), protocol 122. Measured from the model: 152 m, beam 20.8 m, keel 9.4 m, masthead 41.5 m.
- The anchorage moved to (3300, 270) with a 160 m swing circle: the sea's south wall (`BAY_BOUNDS`, z 520) leaves only 529 m between the highway and the wall, so the spec's 250 m circle didn't fit.
- Boarding is from the water anywhere within 3 m of the hull for now (the ladder comes with the deck in phase 5). Riders get the two bridge wings; the gun stations arrive with their weapons.
- Phase 2 (she looks right) is built: `assets/models/destroyer.glb` (hrd4588's DDG-125, CC BY, imported unsimplified at 75k triangles with the parked helicopter's materials dropped by `import-model --drop`; the simplified import mangled the hull bottom). `BIG_HULLS` in `marine.ts` draws her by distance from the camera: LOD0 (LOD1 on Low) near, LOD1 from 250 m, the sloppy 5k LOD3 from 450 m, out to 78 % of the far plane; LODs load only within 2.5 km. Past that `warship-proxy.ts` (about 200 flat triangles, squeezed past the far plane, registered with FarLayers) puts her on the horizon. Her wake is a long `WakeStyle` with a beam-wide propeller wash. At the helm: the 'ship' camera zoom (165 m back, 16 m orbit lift), a HUD line (telegraph, knots, rudder, metres under the keel: amber under 3, red under 1), and GAS/BRAKE read AHEAD/ASTERN on a phone. `WARSHIPS` now defaults to 1. Still to come: night navigation lights, her own engine recording (the inboard stands in).
- Phase 3a (the 5-inch) is built: `shared/warship-guns.ts`. Seat 2 is the gun station (number keys or SEAT on a phone switch stations aboard; the destroyer never hands out a personal weapon). The gunner's view trains the mount (150 degrees each side of the bow, -15 to +65 degrees, 30 and 20 degrees a second) and rides on the tank's `turret`/`gun` wire fields (protocol 124). FIRE sends a 5-inch shell (`NAVAL_SHELL_KIND`, ballistic at 300 m/s, 1.5x the tank shell's damage and blast) every 3 s from a 20-round drum that reloads in 20 s once empty. Shells pass through her own hull. The client cuts the gunhouse and barrel out of the model by box (`warship-parts.ts`) so they turn, puts the camera over the mount (stopping short of the superstructure), and shows the fall of shot. Phase 3b brings damage and sinking, 3c the Phalanx and the 25 mm mounts.
- Phase 3b (damage and sinking) is built: `shared/warship-damage.ts` and `server/warship-wrecks.ts`. A blast measures to her steel (hull and superstructure box), not her middle; a rocket bursting on her costs a fifteenth of her health (`DESTROYER_BLAST_SHARE` in `armor.ts`), so about 15 RPGs sink her; bullets, melee and falling buildings do nothing. Her flooding rides in `dents` (bow, midships, stern, port, starboard, 0..255): it trims her by the flooded end, lists her to the flooded side (in `stepDestroyerHelm`, so the helm's prediction agrees) and takes up to 60 % off her speed. At zero health everyone aboard goes into the water and she settles, rolls and slides under over 75 s on the server's `y`/`pitch`/`roll` (`sinkPose`), lies on the seabed 10 minutes (2 in the cruise channel), then a fresh ship comes back to the anchorage. Kill credit is the last attacker's wreck crime, as for vehicles. On the client: up to four deck fires with tall smoke columns where she's been hit, air bubbling up as she goes, and the far silhouette hides once she's under. Local testing: `SHIP_HITS=count@seconds` puts rockets on her side. Not yet: coarse collision on the wreck for divers, scorch decals, the surge that pushes nearby boats away.
- Phase 3c (the close-in guns) is built: `shared/warship-mounts.ts`. Seat 3 is the Phalanx on the hangar roof (covers everything but a 60-degree cone forward; -20 to +85 degrees), seats 4 and 5 the 25 mm mounts on each beam (85 degrees each way of the beam). The Phalanx slews after the gunner's aim at 100 and 90 degrees a second, its aim riding a new `mounts` wire field (protocol 125), fires a round a tick (14 damage, 600 m) and heats: about 4 s of trigger locks its barrels until they cool below 35 %. A rocket passing within 6 m of its stream bursts (12 % a round), so a held stream knocks down an incoming RPG most of the time. The 25 mm fires five rounds a second (40 damage, 1 km) and each round bursts with a small blast that hurts boats and aircraft. Shooting at the shore from her (any gun) is a `navalStrike` crime (10 heat). The client cuts the Phalanx out of the model so it turns, puts the gunner's camera over the mount (over the radome for the Phalanx), and draws the stream from the mount. Not yet: the 25 mm mounts don't turn on the model, police boats don't target exposed crew, no own gun sounds (the minigun and chain gun stand in).
- Phase 4 (missiles, torpedoes, re-arm) is built: `shared/warship-missiles.ts`. Seat 8 is the missile station (combat information centre; the camera rides high over the ship). RELOAD cycles three modes. LAND ATTACK: FIRE launches a cruise missile out of the forward cells at the crosshair (up to 2.5 km); it boosts up, cruises at 30 m, dives in the last 140 m and bursts like a HIMARS rocket (a `navalStrike` crime ashore). 4 rounds, 20 s apart. ANTI-AIR: lock an aircraft or helicopter (3 km, the Stinger's lock time), FIRE sends an aft-cell missile that homes on it. 8 rounds, 4 s apart. TORPEDO: FIRE drops one from the tube on the side the crosshair is on; it runs at 4 m under water at 20 m/s, seeks the nearest hull in a 20-degree cone (300 m) and wrecks a boat or the sub outright, or counts as three heavy blasts on a destroyer. 6 rounds, 10 s apart. Torpedoes leave a bubble trail and throw a white column when they burst. Stocks ride a `magazine` wire field (protocol 126) and refill when she sits within 100 m of her anchorage, stopped, for 60 s. Not yet: own launch sounds (the HIMARS's stand in).
- Phase 5 (helipad and walkable deck) is built: `shared/warship-deck.ts`. Her deck is a height field measured off the model (`destroyer-deck.ts`, generated by `tools/assets/src/make-destroyer-deck.ts`: the top surface sampled every 0.5 m, rails, masts and barrels opened away, the flight deck levelled, an invisible 1.1 m rail at her edge), a collider that rides with her box (physics `addDeck`); under it her box is only the hull below the waterline. Leaving a station while she lies stopped puts you on the open deck beside it; Use on deck takes the station you stand by (or a helicopter on her flight deck, which comes first). Getting under way puts anyone walking her deck into a free rider's place, or the water. Helicopters land on her flight deck as on a helipad and are carried while she sails; a pilot climbs out onto the deck. On foot the camera stays out of her walls. The anchorage has a map marker. Not built: anchor chains and the anchor-drop sound, landing on a moving deck as a tested feature (it works because the deck moves with her, but nobody has flown it), ladders between her deck levels (her 01 level and hangar roof are reached only by stepping off a station).

1. **It sails (shared and server).**
   - `warship.ts` handling, the grounding and bridge-collision rules, and the anchorage check.
   - The helm, rider seats, boarding by the ladder, and the protocol bump.
   - Vitest tests: handling numbers, grounding on the shelf, keys bank and glade bed, a channel transit, a mast striking an approach girder, and pier hits.
   - Dev capsule visuals only.
2. **It looks real (client).**
   - The DDG-125 model through the pipeline with LODs, the proxy, lazy loading, wake and foam, the helm HUD and touch controls.
   - Perf runs on Low and Medium, and screenshots in the real game.
3. **Guns.**
   - The 5-inch gun, the Phalanx with rocket interception, the 25 mm mounts, damage zones, sinking and the wreck, police reactions, and sounds.
   - The two-client e2e test, labelled `full-ci`, and `pnpm perf:server`.
4. **Missiles and torpedoes.**
   - The land attack missile (HIMARS-rule building test) and the anti-air missile (lock, flares).
   - Torpedoes: the tubes, the under-water run, homing on boats and the submarine, and the water column.
   - Re-arming at the anchorage.
   - Perf and screenshots again.
5. **Helipad and walkable deck at anchor, and polish.**
   - Deck colliders when stopped, helicopters landing on the pad and carried under way, anchor chains and the anchor-drop sound.
   - A map icon and minimap marker (`mapPois` for the anchorage).

#### Later: a battleship

An Iowa-class battleship (USS New Jersey model above, 270 m, keel 11 m, three triple 16-inch turrets) would reuse every system above. Its main battery would follow the HIMARS rule (one shell is one HIMARS rocket) with 27 shells per sortie. It needs a second anchorage, about (3300, -450) north of the highway. It's left out of this spec until the owner asks for it.

#### Open questions for the owner

1. **Name.** *Calloway* is a placeholder. A fictional name fits the fictional city; the real one (USS Jack H. Lucas) could be used too.
2. **Missile and torpedo supply.** Four land attack missiles, eight anti-air missiles and six torpedoes, then re-arming at the anchorage for 60 s. Is that the right brake on shelling the city, or do you want more?
3. **Landing on a moving deck.** The spec lets a helicopter land only while the ship is at anchor, and take off any time. Landing while it sails is harder, both to fly and in the netcode.
4. **Walking on a moving deck.** The first build only lets players walk on deck at anchor. Walking around while the ship sails needs moving-platform support in the netcode, which is new and about a week of work. Should it be a later phase?
5. **Zombie rooms.** Should the destroyer appear there too? Zombies can't reach a ship, so it would be a safe haven.
6. **NPC warships.** The spec is players only. An AI-crewed enemy ship that patrols and fires back would be a separate feature.
7. **Sound sources.** The best recordings of this ship's gun and missile launches are public-domain US Navy videos on DVIDS, which cloud threads can't reach. Are you willing to download two or three videos when phase 3 starts? The fallback is reworking our tank and rocket recordings.

### Windscreen ejection on hard crashes (phase 1 built)

The owner asked on 2026-12-05: "if I run into something really hard, I get thrown out of the car through the windshield and land on the ground like I ragdoll through the windshield." This section specs it. The owner said go on 2026-12-06 (issue #779).

**Built in phase 1 (branch `windscreen-ejection`).** Players only, in both static-world and car-vs-car head-on crashes (the car-vs-car path already fed `sim.onCrash` with a mass-weighted speed, so it came for free).

- `shared/eject.ts` holds the rule, the launch, the damage table and the belt step. The numbers are as specced, with one change: launch speed is 0.75 x the impact speed, not 0.75 x the car's speed before the hit. Reconstructing the pre-hit speed in a car-vs-car hit threw bodies too fast and too far.
- The throw is a plain fall with its own `vy` (`fall.ts` `startThrow`/`isThrown`/`endThrow`). The wire carries `vy` for every plain fall (protocol 122), so the thrower's own prediction follows the same arc. That replaces the `Ejected` message the spec planned. The body flies through cars on the server (`moveAirborne` ignores them), and run-overs skip it until it lands.
- `server/src/ejections.ts` owns the belts (they buckle after 1.5 s under 2 m/s, and at any later 1.5 s stop), queues ejections from `onCrash`, and flushes them after the driving step. It hurts the body on landing: the glass damage, plus the slide unless the body lands in water.
- A crash now webs the windscreen. Only an ejection shatters it, and that throws no pebbles. Belted occupants stay in, take `beltDamage`, and get a webbed windscreen.
- Rear passengers stay in the car and take the glass damage.
- A body killed in mid-air keeps falling instead of hanging there.
- On the client, the ragdoll leaves from the seat. It turns over forward about 6 rad/s, with the head and shoulders leading and the legs trailing, and car contact stays off until it lands. The thrower hears glass, and the local player hears a quiet buckle click.
- Checked in the real game with lock-step headless captures (side and chase views, `/mnt/project-files/windscreen-ejection/`).

**Built in phase 2 (branch `npc-windscreen-ejection`).** Traffic and police drivers, and the car that gets hit.

- A quarter of traffic drivers ride unbelted. That's fixed per car (`npcUnbelted`, a hash of its id). Officers and guards are always belted.
- An unbelted traffic driver goes through the glass as a pedestrian (`Pedestrians.throwOut`). The pedestrian is down at once and is carried over the cars at the launch speed for the arc's air time (`fly` in knockback.ts: no friction, cars ignored, a wall ends the flight). The injury lands as they come down (`onLand`, scaled to `PED_HEALTH`).
- The snapshot's `ejected` list (protocol 124) gives clients the launch, including `vy`, so the pedestrian's ragdoll flies the same arc a player's does. A belted traffic driver or officer is hurt in the seat (`Combat.hurtDriver`), and dies slumped at the wheel past about 70 m/s.
- A car hit nose to nose by another (`sim.onBump`) now throws its own unbelted people too, players included. They carry the speed their car was going before the hit (`ejection(..., struckDv)`, at least `EJECT_STRUCK_MIN` 4 m/s), so a parked car's driver tips out over the bonnet.
- No heat for these crash deaths yet. The spec only charged a player who caused the crash, and police are always belted, so they never go through the glass.

**Built in phase 3 (branch `windscreen-hole`).** The windscreen a body went through.

- When the windscreen goes to shattered, `CarGlassView.tear` swaps the web for a torn sheet that stays in the frame: a generated canvas texture (`tornTexture`) with wandering cracks, rings, a crushed zone and a ragged hole cut clean through, masked to the screen's trapezoid. It's fitted to each car's pane from its `CarCabin` and centred on the driver's side (`TORN_HOLE_U`), mirrored for right-hand-drive cars.
- Blood (four splashes) goes on the torn rim only when a body went through: not when the screen was shot out or blown in with other panes.
- No crunch sound yet; the thrown occupant still uses the existing glass break.

**Not built yet:**

- A dead driver (`corpse`) thrown out.
- The camera FOV punch.
- The windscreen crunch sound (phase 3).
- The belt strap and airbags.
- `pnpm perf:server` was not run before and after. The added per-tick work is one belt entry per seated player.

**Short version.** A head-on crash into something solid at 20 m/s (45 mph) or more throws an unbelted driver or front passenger out through the windscreen. The seatbelt buckles itself after you've sat in the car for 1.5 s, so only someone who peeled off at once goes through the glass. A belted occupant stays in the seat and takes a smaller injury instead. They fly in a low arc carrying most of the car's speed, land, and tumble. Between 45 and about 65 mph you usually live, badly hurt. Above about 67 mph it kills you. Everything is built on systems we already have: the crash handler, car glass, seats, the fall, the bail tumble and the client ragdoll. Nothing new needs to be downloaded.

#### What exists today (checked on main, 2026-12-05)

- **Crash events.** `sim.onCrash(v, incoming, nx, nz)` fires when a car hits the static world (`packages/server/src/combat.ts`, around line 634). It gets the impact speed into the obstacle and the contact normal. Car-vs-car hits go through `room.ts` (the `hard` speed, around line 438). Damage is `crashDamage()` in `shared/vehicle.ts` (`CRASH_DAMAGE_SPEED` 7 m/s, `CRASH_DAMAGE_PER_MS` 2.6, knee at 55 m/s). Only the car is hurt today: occupants feel nothing.
- **Car glass.** `shared/car-glass.ts` keeps six panes at 2 bits each in `VehicleState.glass` (`Pane.Windscreen` is 0, `SHATTERED` is 3). A crash over `CRASH_GLASS_SPEED` already shatters the pane on the side that hit. Each car class has a measured `CarCabin` (windscreen slope, roof, belt line, seat).
- **Seats.** `shared/seats.ts`: two or four seats per car class, four in the Humvee, the tank's commander, boat seats, eight in the Black Hawk.
- **Bail tumble.** `shared/bail.ts`: leaving a car above 5 m/s throws the driver out of the door with half the car's speed (at most 8 m/s), a knockdown slide, and 2.2 damage per m/s over 5 (at most 75). It's a horizontal slide only, with no upward arc.
- **Falling.** `shared/fall.ts`: `MoveMode.Fall` keeps the horizontal speed, and `PlayerState.vy` already carries a vertical speed (the jetpack and wingsuit use it). Landings deal 8 damage per metre past 4 m. A fatal fall splats the body, and from `FALL_GIB_DROP` (30 m) it bursts. The wingsuit already has wall-impact and ground-impact rules and a crash damage curve (`shared/wingsuit.ts`: `WALL_CRASH`, `groundImpact`, lethal at about 23 m/s).
- **Ragdolls.** `packages/client/src/ragdoll/` is a client-only Rapier ragdoll (PR #50) with a human and a dog rig. It already takes a `launch` velocity from a vehicle (bails and carjack throws, PR #244), and its cars have slick bodies and a raked windscreen collider so bodies roll over them (PR #389). Server people are capsules with a `down` state and a knockdown slide.
- **Kill cam** (`client/src/kill-cam.ts`) is being switched off. Nothing below depends on it.

#### The rule

All of it lives in one pure, deterministic function in a new `shared/eject.ts`: `ejection(v, incoming, nx, nz, seat)`. It returns null or a launch. The server calls it, and unit tests pin it.

- **Head-on only.** The hit must come from within 40 degrees of the car's nose (the contact normal against the car's forward direction, cos 0.77 or more). Side hits, rear hits and rollovers don't eject in this build (see the open questions). A frontal hit is the case where a real unbelted body goes forward through the glass.
- **Threshold: `EJECT_SPEED` 20 m/s** (72 km/h, 45 mph) of impact speed into the obstacle. Below that the occupant stays in the seat, as today. Crash tests put an unbelted occupant into the windscreen at 30 mph (NCAP's 48 km/h), but going all the way through takes more. 45 mph means a parking-lot tap or a scrape never ejects anyone, while a highway-speed hit on a wall, pole or truck does. Every car class can reach it: sedans top out around 51 m/s, police cars 65, the Cheetah 89.
- **The seatbelt buckles itself (owner's call, 2026-12-05). There's no button.** Sit in a seat for `BELT_TICKS` 45 (1.5 s) while the car is moving under `BELT_STILL_SPEED` 2 m/s, and the belt goes on. Floor it before that and you ride unbelted. The belt also buckles at any later stop of 1.5 s, like buckling up at a red light. It stays on until you leave the seat. Every occupant has their own belt, passengers included. That reading of "peel off immediately" is mine: the owner can say if stopping later shouldn't buckle it.
  - **Where it lives.** Server only. `beltedAt` per occupant sits in the room's seat state (rule 1 of the online-ready rules), set from the tick the person sat down and the car's speed since. Nothing new goes on the wire. The local client works out its own belt from the same rule over its predicted car, so it can play the click.
  - **What you notice.** A quiet buckle click for the local player when it goes on, from an existing CC0 sound or one from Freesound, and nothing else. There's no HUD icon, which suits a realistic game. Phase 3 can draw the belt strap on the seated body if it reads well in screenshots (open question 8).
  - **A carjacker** usually floors it at once, so they ride unbelted unless they stop for 1.5 s. That's the intended risk.
- **Who goes.** An unbelted driver or front passenger (seats 0 and 1). Rear passengers are thrown into the front seats and take the windscreen damage below, but stay in the car in this build (open question 3). A dead driver who is still in the car (`VehicleState.corpse`) goes too, so a corpse doesn't stay slumped at the wheel after a 60 mph hit.
- **Which vehicles.**

| Vehicle | Ejects? | Why |
| --- | --- | --- |
| Every car class, taxis, police cars | Yes | Ordinary cars with laminated windscreens. |
| Bayvault cash van (armored truck) | No | An armored windscreen and belted guards. |
| Humvee | No | Military, belted, a small armored windscreen. |
| Tank, HIMARS | No | No windscreen. The crew is inside armor. |
| Aircraft | No | `crashAircraft` already handles them (wreck, pilot ragdoll). |
| Boats, jet skis | Later (phase 4) | The real version is being thrown overboard, not through glass. |
| Motorbikes | None exist | If bikes are added, they throw the rider over the bars at a much lower speed. |

#### The launch

- **Speed.** A real unbelted body keeps going at roughly the car's speed before the impact, minus what the glass and dash take out of it. Launch speed = `EJECT_CARRY` 0.75 x the car's velocity over the ground just before the hit (`carVelocity()` in `bail.ts`), capped at `EJECT_MAX_SPEED` 32 m/s. The handler runs inside the step, so phase 1 confirms that `v.speed` hasn't already been cut by the time `onCrash` fires, and keeps a copy from before the step if it has.
- **Angle.** The body goes up the bonnet and windscreen ramp: vertical speed = `EJECT_LIFT` 0.27 x horizontal (about 15 degrees), plus 1 m/s. At 20 m/s that's a 6 m/s rise, about 2 m up and 20 to 25 m through the air before the tumble. At the 32 m/s cap it's about 50 m. Recorded throw distances for real ejections run from about 10 m to 40 m or more. That's my rough understanding, not a checked source, and phase 3 tunes it against real crash footage.
- **Start point.** The body starts at the windscreen pane's middle, on that seat's side (`fromCarFrame` over the cabin's windscreen line), just outside the glass. It must not collide with its own car for the first 0.4 s, or it bounces back into the cabin. That was the bail bug fixed in #244.
- **The windscreen breaks.** Ejection sets `Pane.Windscreen` to `SHATTERED`, whatever the pane was at.

#### Damage and survival

Two hits: the windscreen, then the ground.

- **Through the glass:** `EJECT_DAMAGE` 35 plus 3 per m/s of impact over 20.
- **Landing:** the drop uses the fall rules (`fallDamage`), and the slide along the ground uses the bail formula on the horizontal speed at touchdown (2.2 per m/s over 5), without the bail's 75 cap.
- **Belted occupants stay in the seat.** At or over `EJECT_SPEED` head-on, a belted driver or passenger takes `BELT_DAMAGE_PER_MS` 2 per m/s of impact over 20, and nothing below 20. That's 20 at 30 m/s (67 mph, where an unbelted person dies), 50 at 45 m/s, and lethal at 70 m/s (about 157 mph), which only the Cheetah reaches. They stay seated (a dead one slumps, the existing `corpse` path), the car is free to drive if it still runs, and the windscreen cracks from the crash as it does today. It doesn't tear open: no one went through it. On screen, the body is thrown forward into the belt and snaps back (a client-only spring on the seated pose's trunk lean, `leanTrunk`, so the legs stay in the footwell). The camera gets the same impact shake. Airbags are open question 9.
- **Mid-air into a wall, pole or another car:** the wingsuit's crash damage (`shared/wingsuit.ts`), which kills at about 23 m/s.
- **Into water:** the water takes the landing, as for any fall, so you swim. Thrown off the high bridge into the bay, you live.

| Impact | Through the glass | Landing slide | Total of 100 | Result |
| --- | --- | --- | --- | --- |
| 20 m/s (45 mph) | 35 | about 22 | about 57 | Live, hurt. |
| 25 m/s (56 mph) | 50 | about 30 | about 80 | Live, barely. |
| 28 m/s (63 mph) | 59 | about 35 | about 94 | Live only from full health. |
| 30 m/s (67 mph) and up | 65+ | 38+ | 100+ | Dead. |

- On landing, a survivor gets the usual knockdown (the ragdoll lies still, then the get-up clip plays). No input is needed.
- A death plays out as a body tumbling to rest. No splat flattening, because that's for straight drops. The burst only happens past `FALL_GIB_DROP`, as with any fall. The death screen is the usual one.
- **Realistic gore:** blood on the torn windscreen (the existing car-glass blood decals) and a short smear where the body slides (the existing blood decals). No dismemberment from an ejection alone.

#### Netcode

- **The server decides.** `Combat` calls `ejection()` from `onCrash` and from the car-vs-car path in `room.ts`. For each occupant it ejects:
  - unseat them, as `toggleVehicle` does;
  - put them in `MoveMode.Fall` at the start point, with the launch's horizontal speed and `vy`;
  - set the knockdown that starts on landing;
  - apply the windscreen damage;
  - send a new **`Ejected` event message**: vehicle id, seat, person kind and id, launch velocity, tick. It needs a new message type number, a round-trip test and a protocol bump. It carries no strings, and nothing goes in the 15 Hz snapshot.
- **The ejected player's own client follows the server.** It doesn't predict the body leaving. The rule depends on the crash speed, and in a car-vs-car hit the other car is interpolated, so a predicted ejection would sometimes have to be taken back. That would be a visible snapback, which rule 2 forbids. The server's word arrives one tick plus half the round trip after the hit, about 80 to 150 ms. That roughly matches when a real occupant reaches the windscreen in a crash test (the crash pulse lasts about 100 ms), so the wait looks right rather than late. Reconciliation then takes the server's Fall state and replays inputs from that tick, as it does for any knockdown.
- **What the client does predict right away** (cosmetic only, nothing to take back): the impact camera shake and the crash sound. The glass state still comes from the server.
- **The car.** Once its driver is gone, the client stops predicting the car and interpolates it. It has just hit something and stopped on both sides, so the handoff shouldn't pop. Phase 1 confirms that with a test.
- **Other clients** see the ejected body through the `Ejected` event: the ragdoll starts at the windscreen with the launch velocity instead of guessing from interpolated positions.

#### Ragdoll and looks

- **Reuse what we have. Nothing to download.** The standing rule is to use existing open-source work before building our own. The ragdoll we already have is built on Rapier (`@dimforge/rapier3d-deterministic-compat`), and Rapier's ragdoll examples are the same joints-and-capsules setup our rig already uses, so they add nothing. No CC clip shows a car ejection. Real ejected bodies are limp anyway, which is exactly what a physics ragdoll does, and better than any canned clip. The get-up clips we have cover survivors.
- **Changes to the ragdoll:**
  - `launch` gains `vy` and a start position;
  - the body goes limp from the seated pose, not from standing, so the limbs start folded like a driver's;
  - the ejecting car's windscreen collider is off for that body for 0.4 s.
- **The windscreen looks real.** A laminated windscreen doesn't fall out in pebbles the way side windows do. It stays in the frame as a sagging spiderweb with a ragged hole where the body went through. When `Ejected` names the seat, the client draws the windscreen as the existing web decal with a cut-out hole on that side, bowed outward, with blood at the edge of the hole. Late joiners see the plain web: the hole isn't synced, it's cosmetic. Separately, every windscreen break should stop dropping pebbles (side and rear windows keep them), because pebbles are wrong for laminated glass.
- **Sound.** The crash we already have, a laminated-glass crunch, then body hits on landing. The current glass-break and body-impact sounds come first. If a laminated crunch is missing, take a CC0 one from Freesound (about 20 KB, loaded on the first crash, never in the first download) and add it to `CREDITS.md`.

#### Camera

- **At impact** (predicted): a 0.25 s shake with a small FOV punch. No slow motion, because a shared room can't slow time.
- **On ejection:** the car camera blends over 0.3 s from its boom to the ragdoll's pelvis, trailing behind and slightly above along the flight path. Mouse look stays free. It uses the on-foot camera's sphere-cast boom so it never clips into walls (PR #481).
- **On landing:** the camera holds while the body tumbles, then it's the usual knockdown and get-up, or the death screen.

#### Prompts, desktop and phone

- **None.** Ejection is automatic, with no HUD text, which suits a realistic game. Getting up needs no input, as with any knockdown.
- **The seatbelt has no control** (the owner said so). It buckles on its own, so there's nothing to add to `controls-data.ts` and no phone button.

#### NPC traffic and police

- **NPC belts.** A seeded quarter of traffic drivers ride unbelted (by vehicle id, so it's deterministic). Police officers are belted, except in a pursuit they joined less than 1.5 s after getting in. Peds who get into a car follow the player rule.
- **Unbelted traffic drivers and patrol-car officers are ejected too, by the same rule.** The server turns the seated driver into a pedestrian with the existing carjack pull-out path (`Room.pullOutDriver` and its thrown variant `jackEject`), places them at the start point, and knocks them down with the launch's horizontal velocity (`Pedestrians.knockDown`). The arc is client-only: the `Ejected` event's `vy` drives the client ragdoll, and the server only tracks the ground slide, as it already does for peds hit by cars. Ped health takes the same damage. A police officer who dies counts as a police kill, as now, but only when a player caused the crash (by driving into the car or being the car that was hit). A traffic car driving into a wall on its own draws no heat.
- **The empty car** stays where it stopped, with no driver: the existing driverless-car state.

#### Server cost (0.5 CPU)

- It runs only on a crash event. Nothing is added to every tick: no per-tick loop and no new bodies. An ejected player then uses the Fall step every falling player already runs, and an ejected ped uses the knockdown that already exists.
- The handler allocates nothing in the hot path. `ejection()` returns a reused object.
- `pnpm perf:server` must not move. Phase 1 runs it before and after.

#### Perf budgets (never raised)

- **Draw calls:** none added at spawn. The ragdoll and decals are the ones we already have, under their existing caps.
- **Triangles and textures:** nothing new. The windscreen hole is a cut-out on the existing web decal.
- **Download:** no change to the first download. The only possible new file is one small CC0 sound, loaded on demand.
- **Client frame:** one more active ragdoll per ejected person, under the existing ragdoll cap. That's the same cost as a ped hit by a car today.

#### Tests

- **Vitest, shared** (`eject.test.ts`):
  - threshold and frontal cone;
  - launch speed, angle and cap;
  - the damage table above;
  - excluded vehicle classes;
  - the start point is outside the cabin for every car class.
- **Vitest, server:**
  - the belt buckles after 45 ticks sitting still, not if the car passed 2 m/s first, and at a later 1.5 s stop;
  - a belted driver at 25 m/s stays seated with 10 damage, and dies at 70 m/s;
  - a car driven into a wall at 25 m/s throws out its unbelted driver and front passenger with the expected damage, leaves the rear passenger in, and shatters the windscreen;
  - a Humvee, the cash van and the tank at the same speed throw no one;
  - a traffic driver becomes a downed ped;
  - an ejection at 30 m/s kills.
- **Codec:** an `Ejected` round-trip test.
- **Playwright (label `full-ci`, it's netcode):** two clients. One drives into a wall (a server test knob places the car, the way `CAR_AT` does). Both see the body out of the car, the car empty, and no snapback in the ejected player's own positions.
- **The quality rule:** frame-stepped headless captures of an ejection at 25 m/s, from behind and from the side. Use the lock-step capture recipe from PR #389. Screenshots go in the PR before it's done. Unit tests alone don't count.

#### Phases

1. **Players in cars, static-world crashes.** `shared/eject.ts`, the server ejection from `onCrash`, Fall with `vy`, the landing damage, the windscreen shatter, the auto seatbelt and the belted injury, the `Ejected` message, the client ragdoll launch from the seated pose, the camera handoff, and tests. This is the core.
2. **Car-vs-car crashes and NPCs.** The `room.ts` collision path, traffic drivers and police officers as peds, and heat only for crashes a player caused.
3. **Looks and sound.** The torn laminated windscreen with its hole, no pebbles on windscreens, blood on the glass and road, the crunch sound, launch tuning from real crash footage, and the frame-stepped captures.
4. **Later, only if the owner wants it.** Boats and jet skis throwing riders overboard on a hard hit, rear-seat ejection, and rollover ejection through side windows.

#### Open questions for the owner

1. **Seatbelt.** Answered 2026-12-05: there's no button, and the belt buckles itself after 1.5 s in the seat. Built with a later 1.5 s stop also buckling it. Still open: keep that, or buckle only in the first 1.5 s after getting in?
2. **Thresholds.** Answered 2026-12-05: thrown out from 45 mph head-on, dead from about 67 mph, as specced.
3. **Rear passengers.** They stay in the car in this build (in real crashes they hit the front seats). Should they fly out too, past a higher speed?
4. **Rollovers and side hits.** Real ejections often happen in rollovers, through the side windows. Add them later (phase 4)?
5. **Boats and jet skis.** Thrown overboard on a hard hit (phase 4), or leave them as they are?
6. **Humvee and cash van.** Exempt as specced, or eject from them too, past a higher speed?
7. **Zombie rooms.** The same rule applies there by default. Any reason to change that?
8. **Belt strap.** Should the belt be drawn on the seated body (phase 3), or is the click enough?
9. **Airbags.** A deploying airbag is realistic for belted crashes, but it's a new model and a cloth puff. It would come from a CC model, and it costs draw calls only for a few seconds after a crash. Worth adding in phase 3?

## Risks

| Risk | Why it matters | What we do |
| --- | --- | --- |
| **Realistic buildings don't exist for free** | Every old building was made in code. Free realistic modular facade kits are scarce and uneven in style. | Build a small in-house kit (about 30 pieces) in Blender, textured with ambientCG materials, and fill gaps from Sketchfab CC BY. Prove the look in M1 before scaling. |
| **Destruction versus performance** | Intact buildings want merged, batched, lightmapped meshes. Damaged ones need separate pieces. Swapping on collapse can spike frame time and memory. | Pre-fractured pieces load only when nearby. Cap the number of active debris bodies (for example 300 on Medium, 80 on Low) and settle them to static quickly. Bake lightmaps per kit piece, not per building, so damage doesn't break the lighting. |
| **Server CPU at 0.5** | The old game's lag was CPU starvation. Destruction, NPCs, traffic and 16 players all compete for 16 ms per tick. | Budget per system, measure with 16 bots from M1 onward, simulate distant NPCs at lower rates, and keep debris off the server. If we can't fit, the honest fix is a bigger Render plan (HANDOFF #476). |
| **WebGPU renderer maturity** | Three.js `WebGPURenderer` and its post-processing are newer than the classic path. Bugs or slow WebGL2 fallback would hurt phones. | The slice tests both paths. If the fallback fails the phone target, move to `WebGLRenderer` plus pmndrs `postprocessing`. That costs about a week of rewrite, so we decide early. |
| **Phones** | Thermal throttling, memory limits on iOS Safari (tabs can be killed around 1 to 1.5 GB) and weak GPUs. | Low tier: no SSAO, half-resolution post-processing, 1k textures, short draw distance, fewer debris bodies. Test on a real phone in M1. |
| **Download size** | The kept assets are 106 MB before the city exists. | KTX2 and meshopt, per-district manifests, a CDN, and a first-download cap for the slice. |
| **Animation retargeting** | No locomotion set exists, and retargeting badly gives sliding feet. | Settle the animation source in M0 and test retargeting on one Rocketbox body first. |
| **Licensing** | CC BY needs attribution in the game. One model has no known license. | Credits screen in M7, `CREDITS.md` kept current, and the palm license confirmed. |

### Go or no-go check after the slice

We go on to M2 only if all of these hold:

1. **Laptop (integrated GPU, Medium):** p95 frame time under 20 ms while driving through the block at dusk, and through a collapse.
2. **Phone (Low):** 30 fps or better, with no tab crash over 10 minutes.
3. **Load:** playable in under 10 s on 25 Mbit/s, first download under 15 MB.
4. **Memory:** flat over 30 minutes of scripted play (heap and GPU resources within 5 %).
5. **Sync:** no visible snapback at 150 ms latency with two players, checked in the Playwright test and by eye.
6. **Server:** mean tick under 4 ms with 16 bots, measured at 0.5 CPU.
7. **Look:** you sign off on screenshots at noon, dusk and night against the realism targets.

If 1 or 2 fail, we cut post-processing and texture size before changing the stack. If they still fail, we switch the renderer path as described above. If 7 fails, the building kit is the problem, not the engine.

## Blackjack to Las Vegas rules (2026-12-05)

The casino table plays real blackjack. Rules engine `shared/casino/blackjack.ts` (hand-rolled: no npm engine fits a tick-driven, four-seat, server-authoritative table with a wallet; the rules are listed in `TABLE_RULES` and printed on the felt). Six-deck shoe with a cut card a quarter from the back (reshuffled after the round that reaches it); blackjack pays 3:2; dealer stands on all 17s (S17), peeks under an ace or ten and ends the round on a blackjack; insurance (half the wager, 2:1) on an ace, which on a player's blackjack is even money; double on any first two cards, also after a split; split any pair (any two ten-value cards), up to four hands, split aces get one card and don't re-split, a split 21 isn't a natural; late surrender (half back) on the first two cards. Wire: protocol 121, seats carry `hands[]`, `insurance`, `insuranceOpen`; actions Split 10, Insurance 11, DeclineInsurance 12, Surrender 13, Tip 14. The client shows only legal buttons (`legalMoves` in `casino-ui.ts`), split hands side by side with a gold pad under the one in play (`blackjack-cards.ts`). An optional dealer tip ($5, $10, $25) sits beside Stand up at blackjack and beside Step away at roulette; it is never a prompt. Keys while seated: H, S, D, V (split), B (surrender), L.

## Turtle Rocks battery

Issue #809. An Endicott-era concrete coastal battery on Turtle Rocks' east side, its parapet to the cruise channel, with a 3-inch quick-firer in each of its two gun pits.

- **Looks** (#889, #924): two Sketchfab scans (CC BY, `CREDITS.md`) built by `tools/assets/src/make-coastal-battery.ts`. The battery's scan colour is baked into its vertices (alpha marks the earth cover). The client (`client/src/cays-battery.ts`) paints the walls with the kit's tiled concrete and the earth with its grass set, both tinted by that colour.
- **Walking** (`shared/world/turtle-battery.ts`): a 0.5 m height field and wall boxes, measured off the model, are stood on through `slopeAt` and collided with as cuboids.
- **Guns** (phase 2, `shared/coastal-guns.ts`):
  - Each gun is a one-seat vehicle that never moves (`VehicleModel.CoastalGun`, ids 94 to 95). Use mans it, and the gunner stands at the breech.
  - The gun follows the gunner's view at handwheel rates, ±80° from seaward and -2° to +15° of elevation, on the tank's `turret`/`gun` wire fields.
  - The trigger fires the destroyer's naval shell from a 12-round ready rack: one round every 4 s, and the rack takes 15 s to refill once empty. The guns can't be damaged.
  - The client turns the scanned gun to match the aim and shows the 5-inch's fall-of-shot marker and readout.
- **Phase 3 (optional)**: the destroyer as a target that fires back.
