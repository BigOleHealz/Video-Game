# Seabed life

Crabs, lobsters and turtles (and the small things that go with them) on and around the deep shipwreck, over the reefs and by the old wooden wreck.

- **Species and placement:** `packages/shared/src/seabed-critters.ts`. `CRITTERS` lists the species in the fishing format (`FishSpecies`: body sizes in metres, `value` per cm) plus `spearable` and `habitat`. `seabedCritters(lands)` is a seeded, pure placement (every client and the server get the same list); `critterPose(critter, seconds)` is a pure function of the clock (crabs scuttle sideways between two ends and rest, hermit crabs crawl and turn, turtles loop). Nothing is simulated or sent. Wreck perches are found by sampling the wreck's level surfaces (`wreckFloorY`), so nothing sits on an edge or in the steel (`seabed-critters.test.ts` walks every animal for ten minutes).
- **Spearing:** turtles are `spearable: false` (protected); the server's spear code doesn't know these animals yet, so turning on spearing for crabs and lobsters later means feeding `critterPose` into the same ray test the fish use (`fishContact`), and a catch table keyed by `CritterKind`.
- **Client:** `packages/client/src/reef/seabed-life.ts`. One instanced mesh per kind, only animals in range drawn, nothing loaded until the camera is under water (or low over clear water on tiers that see the bed) near a site. Legs paddle, antennae and urchin spines sway and flippers beat in the vertex shader, weighted by a per-vertex `limb` factor worked out at load. The urchin and sea cucumber are built in code (no free realistic model).
- **Models:** `assets/models/seabed/*.glb`, built by `tools/assets/src/make-seabed-life.ts` from CC0 and CC BY Sketchfab scans (see `CREDITS.md`): loggerhead turtle, Caribbean spiny lobster (Smithsonian scan, display board cut away), blue crab, hermit crab (texture baked to vertex colours), cushion sea star. Scans carry calibration charts and boards; the script removes them and reduces to a triangle budget (turtle 3.7k, crab 3.6k, lobster 3.2k, hermit 2.2k, star 1.2k).
- **Debug:** `__game.seabed` (`drawn`, `meshes`, `poseOf(kind, n)`, `freeze(t)`) aims a screenshot at one animal and holds the clock still, which a slow software renderer needs.
- **Tiers:** `critterQuality`: Low keeps 60% of the animals within 26 m, Medium all within 38 m, High within 52 m (each kind has its own, shorter, draw distance). Turtles are always kept.

## Moray eels

- **Dens:** `packages/shared/src/morays.ts`. `morayDens(lands)` is seeded and pure: green morays in lengths of old pipe on the shipwreck's decks and tank tops and in the debris on the sand round it (placed only where the deck is level and clear all along the pipe and in front of its mouth), spotted morays (and a few green) in holes in boulders on each living reef, clear of the coral heads. A den's frame is its mouth, facing out along `yaw`/`pitch`; the structure is drawn in the same frame.
- **Client:** `packages/client/src/reef/morays.ts`, all built in code (no download). The eel is a lofted body with its mouth split along the lip line, teeth and eyes; the lower jaw turns about the hinge in the vertex shader, and the part of the body outside the den curves toward where it looks and sways while the part inside runs straight back and folds away past the den's depth. One instanced draw for the eels, one for the pipes, two for the rocks (two shapes).
- **Behaviour:** `stepEel` (cosmetic, each client works it out from the divers near it): idle with the head out, breathing with the jaw, drifting in and out and now and then pulling right in; turns to watch a diver within about 6 m in front; lunges with its mouth wide at one who comes within about 0.9 m + 0.65 × its length in front, snaps, pulls back in and stays shy for a few seconds. No damage.
- **Debug:** `__game.morays` (`all`, `eelOf(i)`, `pose(i, {out, gape, yaw, pitch})`, `lunge(i)`, `freeze(t)`).
- **Tiers:** `morayQuality`: eels drawn within 20 / 30 / 38 m and dens within 34 / 46 / 56 m on Low / Medium / High.

## Rays

Giant mantas (4.6 to 6 m across, like the big oceanic ones), spotted eagle rays and southern stingrays, in the same pure style: `packages/shared/src/sea-rays.ts` places them (`seaRays(lands)`, seeded) and poses them from the clock (`rayPose`). Nothing is simulated or sent, and none may be speared.

- **Mantas** (3): wide, slow ellipses in open water (the plateau's edge north of East Quay, out over the drop-off, high over the big wreck), flapping a few strokes then gliding, banked into the turn. About every minute each slows and turns a backward somersault (the feeding loop real mantas do), its radius shrunk to fit the water over it.
- **Eagle rays**: three squadrons of three to five in loose echelon over the reefs and the plateau edge.
- **Stingrays**: lying in the sand at the reefs' skirts and round the wreck (dusted with sand), lifting off every half minute or so to glide 5-11 m to a second spot. Only on flat sand or even slopes: the client draws the shelf's curves on a 6 m grid, which could otherwise bury one.
- **Client:** `packages/client/src/sea-life/rays.ts`, built in code (no download). Each species is a lofted disc (planform plus airfoil section) with its own parts (cephalic fins, the eagle ray's head, a stingray's raised eyes and barb), one instanced draw per species. The vertex stage turns each wing point about the centre line by an angle that grows to the tip and runs along the chord as a wave; markings (manta shoulder patches, gill slits and belly spots, eagle-ray spots, stingray mottle) are shaded from body coordinates. `rayQuality`: Low draws within 50 m and keeps half the stingrays; Medium 70 m, High 90 m.
- **Debug:** `__game.rays` (`drawn`, `poseOf(kind, n)`, `freeze(t)`).

## Jellyfish

Moon jelly blooms and Atlantic sea nettles, in the same pure style: `packages/shared/src/jellyfish.ts` places them (`seaJellies(lands)`) and poses them from the clock (`jellyPose`: a slow Lissajous drift round home, a long rise and fall, and a lift of a few centimetres on each beat). Nothing is simulated or sent; they don't sting.

- **Moon jellies**: four blooms of 10-18 (off the East Quay reef, north of the North Bar, by Sand Key, and deeper over the big wreck), mostly in the top few metres.
- **Sea nettles**: singles and pairs out in the open water, tentacles streaming a metre and more.
- **Client:** `packages/client/src/sea-life/jellyfish.ts`, built in code. Each species is one see-through shell (bell, subumbrella, a hanging tentacle curtain whose threads are cut out in the shader, and four twisting frilled oral-arm ribbons), one instanced draw per species, depth-write off. The vertex stage beats the bell (quick contraction, slow relaxation) and sends the beat down the tentacles, which sway together, each thread a touch out of step. The shell is clearest face-on and thickest at its silhouette, with a faint glow in deep water. `jellyQuality`: Low 26 m and half the jellies, Medium 38 m, High 50 m.
- **Debug:** `__game.jellies` (`drawn`, `poseOf(kind, n)`, `freeze(t)`).

## Whale shark

One whale shark (12 m, a big adult) cruising a long ellipse through the deep water north of the plateau, past the drop-off and over the big wreck, 6.5-13.5 m down: `packages/shared/src/whale-shark.ts` (`whaleSharkPose(seconds)`, pure, no sim or wire). A lap takes about 16 minutes, so meeting it is luck. Harmless and not spearable.

- **Client:** `packages/client/src/sea-life/whale-shark.ts`. The body is CanYuTsai's CC BY sculpt (`assets/models/whale-shark.glb`, built by `tools/assets/src/make-whale-shark.ts`, which also widens the front half, flattens the head and bakes occlusion, the angle round the body and fin masks into its vertex colours); a lofted stand-in of the same proportions draws until it downloads (the first time a diver comes in range). The vertex stage sends a sideways wave down the body to the tail. The skin is shaded from body coordinates: the checkerboard of pale spots between bars made of run-together spots, pale lines along the three raised ridges on each side (the ridges are in the bump relief), denser spots on the head, a dull grey-white belly, five gill slits with overlapping flaps ahead of the pectorals, the mouth's gape and small eyes. One draw, only when a diver is within 60/85/110 m (`whaleSharkRange`).
- **Feeding:** every 150 s it filter-feeds for 40 s (`WHALE_SHARK_FEED`, `whaleSharkFeeding`; the pose's `gape`): the vertex stage drops the lower jaw about a hinge behind the mouth's corners, the skin stretched across the gape is shaded as the dark mouth with gill rakers, the head lifts and swings, and the trevally open out round it.
- **Escorts:** `Escorts` in the same file, one instanced draw of the reef fish body: 16 young golden trevally in a loose shoal at its mouth and three remoras riding upside down on its belly and flank (seated on the sculpt's skin by raycast when it loads, carried by the body's bend, `bendAt`).
- **Debug:** `__game.whaleShark` (`drawn`, `where`, `freeze(t)`).

## Whales and the giant squid

Tickets #793 and #794. Two humpbacks, a bull sperm whale and a giant squid, all pure functions of the room's clock (`shared/src/whales.ts`, seconds = server tick x `TICK_DT`): the server simulates and sends nothing, and every client in a room sees the same blow, breach and fight.

- **Humpbacks** (14 m and 11.5 m) circle the deep strip east of the plateau (`HUMPBACK_ROUTE`, x 450..670, z -630..-330, north of Cayo Pilar). A 330 s cycle: 70 s at the surface blowing every 17 s, a fluke-up dive, about 4 minutes at ~20 m, a slow rise. 40% of the leader's surface spells end in a breach (`humpbackBreach`, seeded by cycle).
- **Sperm whale** (15.5 m) circles open water south-east of the keys (`SPERM_ROUTE`). A 14-minute cycle: logging at the surface with his low forward-left blow every 13 s, then about 10 minutes at ~38 m.
- **Giant squid** (8 m with its arms): only about for 9 minutes before each fight, hovering ~34 m deep near `fightSite()` (about x 1434, z 166).
- **The fight**: one sperm cycle in four (`FIGHT_EVERY`), so about once every 56 minutes of room time, 80 s long, at `fightSite()` ~24 m deep. He comes down on the squid, it grips his head with its mantle along his flank, he rolls and twists, it inks at 14, 27, 39 and 50 s. Then either it escapes in a big ink cloud and jets away (`fightOutcome` 'escape') or he carries it down ('eaten').
- **Client**: `client/src/sea-life/whales.ts`. One instanced draw per whale species, bodies lazy-loaded from `assets/models/{humpback,sperm-whale}.glb` (built by `tools/assets/src/make-whale.ts` from CC BY sculpts; ~0.03-0.08 MB each, off the first download). Skins are shaded in TSL from the baked AO and body coordinates. Whales flex up and down. The giant squid is built in code (`giant-squid.ts`: a 12 m Architeuthis with a 2.1 m mantle, terminal fins, eyes, funnel, maroon chromatophore skin and sucker-lined arms; two draws, about 3,000 arm vertices rebuilt on the CPU only while it's in view). Its eight arms and two tentacles are bone chains (`squid-rig.ts`) that curl and writhe, stream back when it jets off, and in the fight spiral round the sperm whale's measured head (`shared/sperm-head.ts`, generated by `tools/assets/src/whale-shape.ts`) without ever entering it. Spouts are `fx.spout`; breach splashes, ink and bubbles reuse existing effects. Drawn within `whaleQuality(tier)` (80 to 150 m under water, 260 to 600 m from above for anything near the surface).
- **Testing**: `?whalefight` brings the next fight on 10 s after joining (a local clock shift, only for that browser) and watches it with a camera orbiting the sperm whale underwater, until a key press or tap hands the camera back. `__game.whales`: `site`, `where` (poses: humpbacks, sperm whale, squid), `fightIn(seconds)`, `freeze(t)`, `spout(x, z, h)`. With fxSpeed slowed (`__game.fxSpeed = 0.15`) spouts and ink hold still enough to screenshot.
- **Not done yet**: they can't be hit (no bleed puff; nothing is server side), boats and subs pass through them, and there is no audio (song, clicks, blows).

## Octopuses

- **Placement:** `packages/shared/src/octopuses.ts`. `octopuses(lands)`: one or two on each living reef's sand (clear of coral heads, on near-level sand) and three on the wreck (level deck or tank top with room for the arms, or the sand round the hull). Each has two or three spots 5-12 m apart that it jets between.
- **Client:** `packages/client/src/reef/octopus.ts`, built in code (no download). The nearest octopuses (1 / 2 / 3 on Low / Medium / High, within 18 / 28 / 36 m) each get a small mesh (~3k triangles) whose vertices are worked out on the CPU each frame (`poseOctopus`): each arm's bend is integrated down its length (curving round the body, a travelling wave, a spiral tip, pressed flat on the ground), skinned in parallel-transported frames so the suckers stay underneath; a web joins the arm bases; the mantle breathes. Colour is per vertex: camouflage by ground (reef sand or rusted steel), blanched pale, flushed dark; the shader adds freckles, suckers, eyes with a bar pupil and papillae.
- **Behaviour:** `stepOcto` (cosmetic, per client): sits (an arm now and then reaches out to feel around); a diver within `FRIGHT` (2.6 m) makes it blanch, flush dark, squirt ink (`fx.ink`) and jet mantle-first with its arms trailing to another spot, where it spreads its arms and fades back to camouflage over a few seconds.
- **Debug:** `__game.octopuses` (`all`, `minds`, `stateOf(i)`, `scare(i)`, `freeze(t)`).

## Goliath groupers

`shared/src/goliaths.ts` places four residents: three on the steel freighter (in the gap at the break, along the stern's
port side, off the bow's starboard side) and one beside the old wooden wreck, each 1.85 to 2.45 m long with two or three
stations it drifts between. Every station is clear of the steel (`wreckTouches`), the sand and the wooden wreck's
footprint, and each can be reached from the next in a straight line. Nothing is sent; each client runs the behaviour.

`client/src/reef/goliath.ts` (`GoliathView`, `stepGoliath`):

- **Hover:** hangs nearly still, sculling its tail, for 20 to 40 s, then **Cruise** to another station at 0.42 m/s.
- **Curious:** a diver within 9 m turns it to face them, and it edges over to 3.4 m away (no more than 6 m from its station).
  It loses interest after about 28 s.
- **Bolt:** a diver within 2.1 m sends it off with a hard tail sweep at 1.9 m/s to the station farthest from them. It
  stays wary (no curiosity) for 14 s.

The body is the reef fish's smooth body built in code (`fishGeometry('round')` in `reef/ambient-fish.ts`: a grouper's
rounded tail instead of the fork), olive-brown and spotted all over, with the reef fish's touch of self-light. The user
preferred this to the repainted grouper scan, which read noisy. Nothing is downloaded. One instanced draw. Tiers draw the nearest 1 (Low, 24 m), 2 (Medium, 32 m) or 4 (High, 42 m). `__game.groupers` has
`stateOf`, `place` and `freeze` for screenshots. The wreck's low-poly ambient "goliaths" were dropped for these.
