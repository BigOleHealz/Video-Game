# Goy Theft Auto: Feature Handoff

As of 2026-11-29. Live doc: https://claude.ai/artifact/G3N5Hdo6hVJgFStCcpFPj3

Compiled from all 334 pull requests (#1 to #538) of BigOleHealz/crowd-sourced-game and checked against main at c540a4a. One feature set was reverted (the first Solana superyacht model swap, #439 to #441, undone by #444; the yacht was later redressed in #507). Eight PRs were closed unmerged and are excluded. Two are still open and listed as in flight: the bank heist (#537) and pier fishing (#538).

## Decision: rebuild from scratch, aiming for realism

Decided 2026-11-29. The goal is to redesign the whole game to look and feel as realistic as possible. That changes the earlier keep-and-edit recommendation. Realism needs a different visual foundation, and that is a real reason to rebuild.

**Why the realism goal justifies a rebuild.** Most of what players see in the old game is built in code from boxes, cylinders and flat colours, with hand-tuned lighting. Realistic visuals need real 3D models, PBR materials, baked or image-based lighting and post-processing. That changes how every location, prop and vehicle is made, so the old view code has little to carry forward.

**Keep:**

- The downloaded models, the scanned characters, the songs and the recorded sounds (see Assets to keep).
- The game design: the major ideas behind the features, places and modes described below. Reimagine them freely. Recreating them exactly is not the goal.

**Port as a starting point:** the server and gameplay rules. That means the heists, mini games, police heat, economy, vehicles' handling, team modes and the multiplayer sync (server authority, client prediction, input acknowledgement, late-join state). The old repo is the reference implementation, and its 310 tests describe the behaviour. The multiplayer sync is proven, so port it closely. Port the gameplay rules too, then adjust them freely as the reimagined game needs.

**Be honest about the ceiling.** A browser game can reach roughly "good modern WebGL" realism: PBR, soft shadows, image-based lighting, SSAO, bloom, filmic tone mapping and real scanned assets. It cannot reach a AAA console open world. The limits are:

- **Download size.** Every model and texture streams over the web. Budget per district, use compressed textures (KTX2/Basis) and meshes (Draco/Meshopt), and stream by distance.
- **GPU spread.** Laptops and phones vary widely. Plan quality tiers from the start, with phones on the lowest.
- **Draw calls and memory.** A dense city needs instancing, LODs and culling, or the frame rate collapses.
- **Server CPU.** The live server is 0.5 CPU. Realism on the client does not change the server budget.

**Prove it with a vertical slice first.** Before committing to the full rebuild, build one realistic district block with walking, one drivable car, day and night lighting, two players in sync and a frame-rate check on a mid-range laptop and a phone. If the slice cannot hold the frame-rate target at acceptable quality, rethink the stack before building more.

## Realism targets

| Area | Target |
| --- | --- |
| Frame rate | 60 fps on a mid-range laptop (integrated GPU) at Medium, 30 fps or better on a recent phone at Low |
| Load time | Slice playable in under 10 s on broadband; later districts stream in without a loading screen |
| Materials | PBR everywhere (albedo, normal, roughness, metalness); no flat-colour primitives in shipped art |
| Lighting | Sun and sky with image-based lighting, soft shadows, a real day to night cycle, practical lights at night |
| Post-processing | Filmic tone mapping, SSAO, bloom, colour grading; anti-aliasing at Medium and up |
| Characters | Scanned or realistic rigged bodies with blended locomotion; no sliding feet |
| Vehicles | Real models with suspension, weight transfer, tyre and engine audio |
| Motion | No rubber-banding: smooth prediction and correction even at 150 ms latency |
| Memory | No growth over a 30-minute session; assets and effects are disposed of when unloaded |

## World map

Read from the current code (`public/brickell-map.js` and the layout files it imports), not from the PRs. Use it for the big ideas: the islands, how they link, what sits where, and roughly how big things are. **Reimagine it rather than recreating it exactly.** A rough top-down sketch with rounded coordinates is in `reference/map/world-map.svg` and `world-map.json`. The original layout files are copied to `reference/map/` for when you need a detail.

**Overall shape.** It's a compact fictional Miami bay, about 500 m east to west and 600 m north to south. There's a chain of three islands running north from the mainland, a military island off to the west with an aircraft carrier beside it, and open water with small mangrove keys all around. Everything is at real-world scale in metres. The flight ceiling is about 73 m.

```
                 N
        Lantern Point (estates, marina, yacht club) ── East Quay docks, jetty, reef
                 │  Lantern Bridge (drawbridge, ~70 m)
 Carrier ║  Military island ══ bridge ══ Harbor Key (beach, market, beach club, courts, fuel)
         ║  (runway, base)                │  Causeway (drawbridge, ~90 m)
                                    Brickell mainland (downtown towers, bank, club, casino resort)
                 S
```

| Area | Rough size | What's there |
| --- | --- | --- |
| Brickell mainland (south) | 120 × 135 m | Downtown grid: 3 north–south avenues × 4 east–west streets, traffic lights, a bayfront seawall with lawns. 10 towers 18–42 m tall (Hotel Maravela and 810 Brickell are the hero towers). Mangle Café and the spawn at the centre, Biscayne Mutual Bank south-centre, Club Lucero on the west seawall, the casino resort (Palma de Sal tower with the Salt Arcade gaming floors, centaur fountain and valet loop) in the southwest corner, Bayfront Motor Works garage in the southeast. Bike and skate shops and about 35 storefronts along the avenues. |
| Causeway | 20 m wide, ~90 m long | An arched road bridge with sidewalks linking the mainland north edge to Harbor Key. Drawbridge leaves open for the yacht. |
| Harbor Key (middle) | 100 × 130 m plus a 40 m east beach | One main avenue up the middle and a ring of waterfront streets. Art Deco "South Beach" avenue, four timber houses, two Harbor Key Market halls, Pelican Fuel (pumps, aircraft apron and marine dock) on the north end, the Beach Club on the east beach, volleyball and basketball courts, and the South Beach Skate Park on the southeast corner. A sand beach on the east, rock shelves elsewhere. |
| Lantern Bridge | ~70 m | Second drawbridge, Harbor Key north end to Lantern Point. |
| Lantern Point (north) | 135 × 130 m | The wealthy island: Palazzo Mare (Italian villa with wings, gallery and pools), Casa Luma, other estates with gardens and hedges, the Lantern Point marina and yacht club, a service garage, market piers on the west shore. East Quay sits on its east side, with guest finger docks, a long walkable jetty, a ferry slip, a high-dive platform, fishing piers, and the coral reef dive site just offshore. |
| Military island (west) | 115 × 160 m | Joined to Harbor Key's west side by a ~70 m bridge with barriers. North–south runway on the west half, two hangars and taxiways, two helipads, a boat dock with RHIBs, checkpoint, barracks, HQ, control tower, motor pool, comms, and a perimeter fence. Rock shore all round. |
| Aircraft carrier | 275 m long | Moored north–south just west of the military island, with a gangway ramp up to a walkable flight deck (about 14 m up) holding jets and helicopters. |
| Water | Whole bay | Deep water around everything, with sharks, dolphins, manatees and party yachts. The seabed is continuous coral and sand with an underwater reef trail from East Quay. Four small mangrove keys sit in the outer bay (two east, one southeast, one west). Distant skyline and landmass backdrops ring the edge. |

**Road network.** The mainland grid connects to Harbor Key's centre avenue over the causeway. Harbor Key's ring streets lead to the Lantern Bridge north and the military bridge west. Lantern Point has its own loop road. NPC traffic and police use these roads, and drivers cross between islands.

**Old Outpost map.** A separate rural alpine county from the first prototype: Pine Depot, Ridge Outpost, a meadow church, ridge and creek lookouts, a ford, a trailhead and a dirt airstrip. It's optional in the rebuild.

## Current features

This is the game as it stands on main, described as players experience it. It is the game design to keep. Names of places and characters are today's. Keep the major ideas and reimagine the details. This is not a spec to recreate exactly. Realism is the bar.

### Core concept

- A browser-based, open-world multiplayer crime sandbox set in a fictional Miami ("Brickell"), with up to 16 players per room. It plays on desktop and on phones.
- Free roam is the default. Players drive, fly, sail, swim, fight, rob, shop and play sports in one shared world. Optional police heat and separate game-mode rooms sit on top.
- A second, older map exists: "Rural Outpost" (Pinewatch), an alpine county with a supply-run objective. It is the original prototype and much less developed.

### World and locations

**Brickell mainland.** A dense downtown with a dimensional skyline, traffic lights and crosswalks, street lamps that light the road at night, storefronts, apartments with visible interiors, and about 35 furnished shops.

- **Hotel Maravela** and **810 Brickell**: furnished towers with lobbies, working elevators, walkable rooms and balconies with working doors.
- **Mangle Café** and the walk-in bike and skate shops (Cadencia, Rueda Libre, Harbor Wheel).
- **Biscayne Mutual Bank**: a freestanding staffed branch with teller, customers and a robbable counter. A full vault heist is in flight (#537).
- **Club Lucero**: a large cabaret club on the seawall with a bar, VIP area, stage, pole dancers and a private booth performance.
- **Casino resort (Salt Arcade / Lantern Club)**: three connected blocks in the southwest. Valet drive around a centaur fountain, marble-and-gold lobby and grand stairs, a triple-height cascade waterfall, gilded gaming floors with slots, crystal chandeliers, a high-limit salon, back bars and a playable blackjack table.
- **Palma de Sal**: an Art Deco gold tower with a crown-jewel penthouse, sky terrace and museum centaur statue.
- Office and residential towers furnished out to the windows, floor by floor.

**Harbor Key** (center island). A South Beach-style waterfront with an Art Deco avenue, sand beach wrapped around the island, Harbor Key Market (four staffed walk-in shops), Pelican Fuel (road, air and marine fuel), timber houses, beach volleyball and basketball courts, a skate park, and the **Harbor Key Beach Club**: a Miami/Ibiza-style venue with a pool, cabanas and a DJ stage.

**Lantern Point** (south). Luxury estates, including the Italian villa **Palazzo Mare** and **Casa Luma**, with safes to crack. Also the Lantern Point marina, pools and the yacht club.

**East Quay.** Guest marina with finger piers, a walkable jetty, a high-dive platform, fishing piers, and the start of an underwater reef trail and dive site.

**Military island** (west). A full base: checkpoint gate, barracks, HQ, control tower, motor pool, comms, hangars, runway and taxiways, helipads, a perimeter fence, patrolling guards and night lighting. A moored **aircraft carrier** sits beside it, with a gangway and a walkable flight deck holding jets and helicopters.

**Water and connections.** Islands connect by causeways and drawbridges that open for the yacht. Bridges have barriers and sidewalks. Shores mix sand beaches and walkable rock shelves. The bay shows reflections, the seabed is continuous coral and sand, and there are seawalls and moving water.

**Time of day.** Day, dusk and night cycle, with a darker night, lit windows and night glow on the big venues.

### Vehicles

- **Cars**: Cheetah supercars in several paints, civilian hatchback, sedan and van traffic, police cruisers with flashers, a crew pickup, fire engines with a water cannon, and Humvees with a roof gunner. Drivable skateboards and bicycles too.
- **Tank**: tracked tank with a turret. It drives through houses, fells trees, crushes cars flat and brings buildings down.
- **Helicopters**: MH-6 Little Bird with crew, forward guns and rocket pods. Pilots can lower a cargo hook and airlift cars and boats. Bail out with a steerable parachute.
- **Wingsuit** (`shared/wingsuit.ts`): hold Shift (on a phone, push the stick all the way) in a free fall with 12 m+ below to spread it. Real numbers (about 42 m/s across, 15 m/s down, 2.7:1; W dives, S pulls up and stalls past the limit, A/D bank). A still exit takes a few hundred metres to get flying, so it's for aircraft exits; towers give a short dive. Space opens the parachute out of the glide; hitting the ground or a wall at flying speed is a gory death.
- **Jets**: F-35A strike jets with cannon, missiles and bombs. Energy-based flight with throttle, drag, stalls, barrel rolls and runway takeoffs and rolling landings. Jets fly from the base and the carrier.
- **Boats**: patrol RHIBs (military interceptor look) with gunners, the Solana superyacht (sun-deck spa, night glow), the Paloma cruiser, eight civilian marina boats, and party cruise yachts with guests and music. Boats have progressive steering, wakes, bow waves and waterline foam.
- **Shared systems**: seat switching and gunner seats, stealing occupied NPC cars (the driver is pulled out), limited fuel with refueling stations, localized damage, flat tires, explosions that kill occupants, and vehicles that splash and sink in water.

### Weapons

- Field carbine (M4A1), Meridian scoped rifle, police sidearm (picked up from downed officers), shoulder rocket launcher, Ember flamethrower, molotov cocktail, baseball bat and arcade sword.
- Per-gun magazines with manual reload, aim-down-sights, tracers and muzzle flash. Bullets have speed and drop, pass through broken glass and car glass, and land on the crosshair.
- Scuba hand spear underwater, and a fishing rod at the piers.
- **Gun store (Ocean Deco Arms, `deco-w1` on Harbor Key, across from the bank):** buy guns, grenades, Molotovs, body armor and ammo for cash at the display counter (E, or SHOP on a phone). Bought guns are kept through death; you respawn with one magazine each. Prices are one table in `shared/gun-store.ts`. Closed in Zombie Survival.

### Combat, gore and destruction

- Health with regeneration between hits, headshots, crouch and prone, ledge climbing, and respawn.
- Client-side ragdolls from gunshots, vehicle hits and blasts, plus jointed fatal falls.
- Realistic blood and gore: killing headshots burst the head, missile kills leave remains, and charred bodies after fire.
- Explosions with a fireball, smoke column, shockwave dust and heavy debris. Vehicles explode with a fuel fireball, flying panels and wheels, then burn as wrecks.
- Building destruction: every building collapses progressively as supports are lost. Towers are reinforced and pancake floor by floor, with base dust and rigid-body debris. Breaches reveal the real interior. Players can walk on the rubble. Destructible glass, hydrants, trees and posts.
- Fire: all wood burns for about 10 seconds then burns down. Explosions ignite it, fire spreads, and fire engines can put it out.

### NPCs and wildlife

- Named Brickell residents with routines and neighborhood dialogue, dog walkers, shopkeepers, bank staff, casino dealer, resort guests, athletes, beach club cast and club dancers. Most use realistic scanned bodies.
- Civilians react to gunfire and violence: they flee, cry out and take cover.
- Dogs (realistic Shiba scan) can be taken, kicked or thrown. A dog whose owner is shot attacks the shooter. Owners chase thieves and recover their dogs. X on foot beside a dog is the head-stomp finisher: a short cutscene (stomper grabs and pins the dog, boot up, boot down) ends with the head bursting in heavy gore. The server pins the dog and kills it (`Combat.stomp`, `shared/dogs.ts` STOMP_*), every client plays the same timeline (`client/src/stomp-view.ts`, `stomp-pose.ts`), and the stomper's camera cuts in for the shot. For screenshots, `__game.stompHold(t)` freezes the timeline for frame-by-frame screenshots.
- Traffic drivers obey signals, signal turns, queue and travel between islands to named destinations.
- Police: optional per-player wanted level (five stars). Officers patrol, respond by car, follow, take cover and only target their suspect. Rural county deputies on the Outpost map.
- Military guards patrol the base.
- Zombies in Zombie Survival: infected look, crawl when legs are hurt.
- Marine life: great white sharks that hunt deep-water swimmers (three-bite kill, gory feeding frenzies), dolphin pods that ride bow waves, manatee herds, gulls and reef fish schools.

### Game modes and mini games

- **Free roam** with optional police heat.
- **Team modes** (Brickell vs Lantern Point, $5M goal): Total Loss (wreck insured enemy property), Repo Wars (steal and auction enemy vehicles and cases), Moving Day (find the hidden $2M gold case).
- **Zombie Survival**: co-op waves on Harbor Key, solo-capable, with a scoreboard and replay. Planned (`docs/PLAN.md` M6b): start with a sidearm and bat, earn points per kill and buy better guns, ammo and armor; everything is lost on death.
- **Supply run** on the Outpost map, by road or air.
- **Bank robbery** at Biscayne Mutual (full vault heist with drill or charge, loot pays out the moment you grab it, no drop-off).
- **Blackjack** at the casino, with spectating and wallet stakes.
- **Beach volleyball** (play to a score, digs, spikes, callouts, winner's prize) and **pickup basketball** (play to 11, dunks, defender, hot streaks, cash prize).
- **Skate park** tricks and scoring, **high dive** with a judging panel and personal records.
- **Spearfishing** on the reef (startled schools, species values, trophies) and **pier fishing** (species fights, weigh-ins and sales in #538).
- **Club Lucero** private booth show.

### Economy

- A cash wallet per player, starting at $0. Cash comes from robberies, safes, loot drops from defeated people, sports prizes, gambling and fish sales.
- Defeat drops your cash and goods in a bag others can grab.
- The gun store is the main cash sink: sidearm $600, shotgun $1,800, SMG $2,500, carbine $4,000, sniper $9,000, LMG $14,000, grenade $250, Molotov $150, armor $1,500 (repair $500), ammo per magazine, an ammo box at 10% off.
- Shops sell repair kits, food that heals and a salvage map that reveals loose loot.
- Fuel stations refuel cars, aircraft and boats.

### Multiplayer and accounts

- Server-authoritative world with client prediction and correction. Everyone sees the same destruction, fires, NPCs and wildlife, including players who join late.
- Separate rooms per mode, direct arrival links (for example straight onto the carrier deck or the fishing pier), and a Tab scoreboard.
- Optional accounts: username and password or Google sign-in, saving lifetime kills, deaths and time played. Guests can still play.

### Audio

- Recorded CC0 sounds for guns, explosions, impacts, melee, molotovs, splashes, crashes, engines, aircraft, boats, sirens, ambience and footsteps on every surface.
- Spatial realism: distance falloff, air absorption, speed-of-sound delay, Doppler, near and far takes, room and outdoor reverb, and bullet whiz-bys.
- Five original songs play on shuffle at Club Lucero and the beach club DJ.
- Synthesized fallbacks for anything that fails to load. M toggles sound.

### Visuals and graphics settings

- Filmic tone mapping with sun-led lighting and shadows.
- Graphics quality selector (Auto, Low, Medium, High), saved per browser.
- Distance detail levels for people, animals and props.

### UI and controls

- Mouse-look without clicking, keyboard controls, and a controls guide.
- Two-thumb phone controls with context-specific vehicle and gunner buttons, landscape and portrait.
- HUD for health, ammo and reload, wallet, fuel, air and depth, vehicle health, wanted stars and mode scores. A district map with landmark routes, minigame scoreboards and an account button.

## Assets to keep

`copy-assets.sh` copies these into a new folder: models to `assets/models/`, audio to `assets/audio/`, Claude-made systems and screenshots to `reference/`, plus one combined `CREDITS.md`. Together that is about 114 MB. CC BY 4.0 models require attribution in the game, so keep the credits and add a credits screen.

### Downloaded 3D models

| Asset | File (old repo public/) | Author and source | License |
| --- | --- | --- | --- |
| 25 pedestrians, police, staff, guests, athletes, dancers | characters/civilian-1 to 25.glb | Microsoft Rocketbox Avatar Library, via a Hugging Face GLB conversion (mapping in characters/SOURCES.txt), on their original 80-bone rig | MIT |
| Player: Mike Alger scan | mike-alger.glb | Doob scan, rig by High Fidelity, via Sketchfab | CC BY 4.0 |
| Player: Pink Girl | pink-girl.glb | samsikua, Sketchfab | CC BY 4.0 |
| Player: Nathan | nathan-animated-003.glb | Renderpeople, Sketchfab | CC BY 4.0 |
| Base guards | army-man-fitted.glb | Darksider Crood, Sketchfab | CC BY 4.0 |
| Scuba diver | scuba-diver.glb | turelljc, Sketchfab | CC BY 4.0 |
| Shiba Inu dog | dog-scan.glb | quander, Sketchfab (via Objaverse) | CC BY 4.0 |
| Supercar | cheetah-supercar.glb | mk2design, Sketchfab | CC BY 4.0 |
| Humvee | low-poly-humvee.glb | SIpriv, Sketchfab | CC BY 4.0 |
| Tank | military/m1-abrams.glb | Artem Goyko, Sketchfab | CC BY 4.0 |
| MH-6 Little Bird | mh-6-little-bird.glb | Muhamad Mirza Arrafi, Sketchfab | CC BY 4.0 |
| F-35A jet | f35a.glb | Yi Tsung Lee, Sketchfab | CC BY 4.0 |
| Aircraft carrier (Eisenhower) | eisenhower-carrier.glb | Muhamad Mirza Arrafi, Sketchfab | CC BY 4.0 |
| Paloma cruiser (SS Minnow III) | ss-minnow-iii.glb | gogiart, Sketchfab | CC BY 4.0 |
| Hangar | j-type-hangar.glb | ElectricLeo, Sketchfab | CC BY 4.0 |
| Chain-link fence | chainlink_fence_tileable.glb | ChoboiAssets, Sketchfab | CC BY 4.0 |
| Carbine (Colt M4A1) | low-poly-colt-m4a1.glb | puresaltt, Sketchfab | CC BY 4.0 |
| Great white shark | great-white-shark.glb | Sealife Fan 3 / charliegodofsharks, Sketchfab | CC BY 4.0 |
| Dolphin | common-dolphin.glb | kenchoo, on a mesh by CGreature, Sketchfab | CC BY 4.0 |
| Reef fish | coral_fish.glb | polyplant3d, Sketchfab | CC BY 4.0 |
| Centaur statue | young-centaur.glb, young-centaur-far.glb | Virtual Museums of Małopolska, Sketchfab | CC0 |
| Lounge chair | palma-lounge-chair.glb | Kuutti Siitonen, Poly Haven | CC0 |
| Lifebuoy | marina-lifebuoy.glb | Hank Kaamura, Poly Haven | CC0 |
| Waterfront palm | marina-palm.glb | Not credited anywhere in the repo | Unknown: confirm before reuse |

The Solana superyacht has no downloaded model on main. The imported 40 m model was reverted in #444, and the current yacht is built in code.

### Music

Five artist-supplied tracks, credited in `public/audio/CREDITS.md`: Greatest Rhymes Ever, Alligator Chedda, Leaky Garbage Drip (with Yung Katsu), Country Healy Trap and Scoopin Dung (Poppin). There is also a bank robbery sound bite (bank-robbery.mp3).

### Recorded sound effects

- **Claude-made library** (#528, #530, #531, #535): 186 CC0 Freesound recordings, trimmed, level-matched and encoded as Opus with AAC copies for Safari, in `audio/sfx/` (weapons, impacts, melee, vehicles, ambience, footsteps). About 1.7 MB of Opus. Every source is listed in `audio/sfx/CREDITS.md`. The rebuild pipeline is in `tools/sfx-build/`.
- **Earlier recordings** in `audio/`: tank engine (CC BY 3.0, Nayckron and qubodup, needs attribution), and CC0 glass, rotor, concrete, building collapse, wood and tree cracks, tire squeal, car hitting a person, tank crushing a car, crowd cries and warnings, and the shark-bite scream.

### Made by Claude in this project (Nov 28 to 29)

These are code-built assets and systems. Use them as a reference for behaviour and feel. Their visuals were built in code, so the new pipeline will likely replace the rendering.

| Area | What it is | Where (old repo public/) |
| --- | --- | --- |
| Fire | Reusable flame and fire kit, flamethrower look, wood burning and spread | flame-fx.js, char-remains.js |
| Explosions | Fireball, smoke column, shockwave dust, debris; vehicle blast with flying parts | explosion-fx.js, vehicle-blast-fx.js |
| Collapse | Rigid-body tower collapse simulation and view | tower-collapse-sim.js, tower-collapse-view.js |
| Gore | Blood, head bursts, shark feeding gore | gore-view.js, water-gore.js |
| Ragdolls | Client-side ragdolls from any hit | edits across existing files, #489 |
| Water | Big crash splashes, hull skin and waterline foam | water-crash-view.js, hull-skin.js, hull-waterline-view.js |
| Graphics | Tone mapping, lighting rebalance, quality selector | graphics-quality.js |
| Audio | Sample bank, spatial audio engine, footsteps, manifest | sound-bank.js, spatial-audio.js, footstep-audio.js, sound-manifest.js |
| Dog | Shiba scan rigged to the existing gait | dog-scan.js, tools/bake-dog-scan.mjs |
| Venues | Club Lucero rebuild and dancers, casino floors, lobby, waterfall, Palma tower and penthouse, Solana dressing, estates, Palazzo Mare, beach club, military base, tower floor plans | club-lucero-*.js, casino-floor-view.js, palma-*-view.js, casino-waterfall-view.js, solana-dressing.js, estate-dressing.js, military-base-*.js, tower-floor-layout.js |
| Casting | Assigned Rocketbox bodies 6 to 25 to police, staff and venue casts | characters/ |
| Previews | Before-and-after screenshots of every reimagined area | docs/screenshots/ (copied to reference/screenshots/) |

The 50 `.webp` textures in the old `public/` have no recorded source. Treat them as replaceable.

## Known issues and constraints to carry over

The biggest carry-over is server CPU: lag on the live game has been CPU starvation, not bandwidth. A rebuild faces the same limit.

| Issue | What it means | Status |
| --- | --- | --- |
| Server CPU budget | At 0.15 CPU players saw snapbacks and dropped inputs. At 0.5 CPU there were zero dropped inputs. Render now runs the 0.5 CPU / 512 MB plan. Keep per-tick server cost as a hard budget. | Live constraint |
| #469 One snapshot per tick | The server sends a snapshot for every catch-up tick. Sending one per timer callback is the first easy win. | Open |
| #470 Input catch-up | Dropping a backlog of inputs causes snapback. Catching up on them is the real fix. | Open |
| #471 to #475 Netcode trims | Fewer simulated gunner rounds, no client disconnect at 150 pending inputs, shutting idle mode rooms, a deadline timer instead of 8 ms polling, measuring snapshot size then delta or interest culling. | Open |
| #476 Render CPU | Raise the CPU allowance if the fixes above are not enough. | Open, not code |
| #119 Mac hitching | Mostly fixed. What is left overlaps #470 and #476. | Open |
| Render auto-deploy | The auto-deploy setting is on but does not fire, likely GitHub app access. Deploys are triggered by hand. | Broken |
| #467 Accounts | Code is merged. Google sign-in needs GOOGLE_CLIENT_ID on Render and a real test. The free Render Postgres expires 30 days after creation. | Needs setup |
| #480 More destruction | Club Lucero, the casino resort, the military base and the beach club are not yet destructible. | Open |
| #408, #430 | Carrier aircraft and blast-opening interiors are merged, waiting on a playtest. | Awaiting check |
| #537, #538 | Bank heist part 1 and pier fishing are open PRs, not merged. | In flight |
| Safari audio | The AAC fallback for Safari is not yet checked on a real Safari. | Unverified |
| #18 | Old Codex PR to connect Bayfront Avenue and the marina streets, still open and likely stale. | Close or redo |
