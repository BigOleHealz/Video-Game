# Destructible buildings

Status: **full collapse and toppling planned** (2026-12-03, below): every destructible building, towers included, can come all the way down, and a tower knocked out on one side topples into its neighbours. **Mansions built** (2026-12-02): Palazzo Mare and Casa Luma break, lose storeys and come down. **Towers built** (2026-12-02): every mainland tower and apartment block loses its upper floors (until 5a lands). Phase 2 (2026-12-02): collapse crush damage, the wanted-level hit, rubble mounds that block cars, collapse dust and stairs. Phase 1 (walk-ins, rebuild) is described below.

## Full collapse and toppling (phases 5a and 5b, planned 2026-12-03)

The owner reversed "towers lose upper floors only" (2026-12-03): **every destructible building can come all the way down**, towers included, and a tower whose base is knocked out on one side **topples that way and can fall into the buildings beside it**. The casino and the military base stay protected and the 10-minute rebuild stays. This replaces decision 2 below.

**5a-1 built (2026-12-03, branch `tower-chunks-to-street`):** every tower is chunks from the street to the roof (7,396 chunks in all, protocol 114). `WalkInPlan.tower` (`towerWalkIn` in `kit-plan.ts`) replaces `walkInBase`: a tower keeps its lobby, its light partitions (the facade carries the floors) and being drawn whole in the merged kit city until its first damage; after that its cell draws the whole tower in its `ChunkSkin` (the kit city leaves it out). `fixedParts`, `Platform`/`Chunk.on` and the tower floor rubble rules are gone. A tower keeps its car block (`carBlock`: road vehicles meet one smooth box over the footprint, and its street-floor wall panels are `carSkip`), so a car can't knock out a tower's facade or catch a door jamb; explosives can. Until 5a-2's storey rule lands, a tower comes down by the connection rule: knock out a storey's facade all round and everything above it falls; the street floor's, and the whole tower goes. Server cost of Hotel Maravela's 1,053 pieces coming down at once, warm, in the container: about 9 ms in the blast and 26 ms the next tick (it was about 130 ms before two fixes): falling glass breaks in one pass over the panes near all the pieces (`Glass.breakNearBoxes`), and a batch of more than 150 pieces splits each into at most 2 x 2 lumps for the crush check. Found on the way: a shot-out window used to cut its hole through the wall panel across the building too (`holeCuts` now checks the pane's facade plane, `WallHole.at`; regression test in `window-holes.test.ts`).

![tower-c2 with a blast in its street-floor corner, drawn whole and cut into chunks (Low, headless)](../reference/destruction/tower-base-breach.png)

![tower-c2's street floor knocked out all round: the whole tower down in a cloud of dust](../reference/destruction/tower-full-collapse-dust.png)

![The heap it leaves (5a-2 makes a tower's heap taller)](../reference/destruction/tower-full-collapse-heap.png)

**5a-2 built (2026-12-03, branch `tower-storey-support`):** the storey rule (`Destruction.failedStoreys`): a tower's storey stands while at least `STOREY_HOLD` (half) of its full-height facade walls' length stands (lintels over doors and the parapet don't count); under that, its walls, its partitions and everything above it fall, its own floor slab staying on the storey under it; `STOREY_CRUSH` (3) or more storeys coming down take the whole tower to the street. A tower's heap is half a metre a storey plus 1.5 m, up to 5 m (`TOWER_MOUND_CAP`), and its foot spills over the sidewalk. Fixed on the way: a tower's roof bulkhead cap and door lintel fell at its first hit anywhere (the bulkhead's walls are partitions, which held nothing up).

![tower-c2's south street front blown out: under half its street-floor walls gone, so it stands (Low, headless)](../reference/destruction/tower-one-side-open.png)

![The east front too: the street floor fails and the whole tower comes down to a 3.5 m heap](../reference/destruction/tower-storey-failed-heap.png)

**5a-3 built (2026-12-03, branch `tower-storey-support`):** when 60 or more of a tower's pieces fall at once (`BLOCK_MIN` in `destruction-view.ts`), the client drops them as one block (`ChunkSkin.fall`: the fallen pieces' triangles from the skin's own buffers, in a group of their own that sinks under gravity with a slight seeded lean, no new geometry) instead of bursting every piece in the air. Only pieces within `BLOCK_SPILL` (4 m) of the street burst at once; the rest burst at street level as the block sinks past them, so dust and debris come out of the ground floor and the heap grows where the building stood. Fixed on the way: a fallen tower's painted storefront rooms kept showing behind panes whose walls had gone, a brown band hanging in the air (`GlassView.showRooms` now skips panes whose wall fell; regression test in `glass-view.test.ts`). Limitation: a first hit that brings a whole tower down before its cell has redrawn it as chunks still bursts piece by piece.

![tower-c2 (Low, headless, about 1.5 s apart): standing, the block sinking, dust from the street floor, the heap; last, from above](../reference/destruction/tower-falling-block.png)

**5b built (2026-12-03, branch `tower-topple`, protocol 116):** a failing tower storey that is lopsided topples (`Destruction.lopsided`): toward a side with no more than 15% of its walls standing (`TOPPLE_GONE`), or away from where the standing walls' centre sits when that is over `TOPPLE_OFFSET` of the half-width off, and only while at least half the side across from it stands (`TOPPLE_HOLD`; gone all round, it drops straight). Knock out one half of a tower's street floor and it falls that way. The block above the failed storey (`inBlock`) goes down at once on the server; the fall is pure (`shared/topple.ts`): a felled tree from a 0.1 rad lean about the weak side's foot (`toppleAngle`, about 3.3 s for a 20 m tower), landing where its top first meets the street or a building (`toppleStop`, a degree at a time against `toppleObstacles`). A destructible building under 60% of the block's height (`TOPPLE_SOFT`) is smashed through as the block reaches it; anything else stops it, leaning on it. `server/src/topples.ts` sends one `Topple` message (`net/topple-codec.ts`, also in a joiner's baseline), and at the landing tick crushes whoever and whatever is under the landed block (`toppleLanding`), breaks the neighbours' chunks there through `breakChunks` (so a chain can follow, capped at `MAX_CHAIN` 3 a second) and stands the debris field (`toppleField`, a mound from the footprint to where the top came down, up to 4 m tall, `Simulation.landTopple`). The toppled pieces leave no heap or rubble on the footprint. The client draws the block tipping over from the skin's buffers (`ChunkSkin.fall` with a `SkinTopple`), bursts its pieces along the strip and rolls dust over the field when it lands (`CollapseView.landed`). A toppled tower's stump can still be dropped, never toppled again. As it starts to go, the tower groans and cracks through its slow first lean (`GameAudio.toppleCreak`, `impacts/topple-creak-*`, CC0 mix built by `reference/tools/sfx-build/build_topple.py`), carried like a blast so it is heard blocks away; a joiner catching up on an old topple hears nothing. Its takes are fetched with the crush sounds at a building's first damage. Traffic, police and pedestrians route round a field that lands across a lane (see "Traffic round rubble").

![tower-c2's east half of its street floor blown out (Low, headless, about 1.2 s apart): it tips east over the street, lands, dust rolls along the strip; last, its field from above](../reference/destruction/tower-topple.png)

### What the player sees

- **Phase 5a, full collapse.** Knock out enough of any storey's walls and everything above it drops as one block, straight down, into a rolling dust cloud. Take out the street floor and the whole tower goes: it sinks into its own dust like a demolition, debris spills out along its base, and it leaves a big rubble heap that spills onto the sidewalk. If three or more storeys come down on a floor, they smash on through everything below them to the street. A single rocket still only blows a hole (decision 6): a storey fails only once about half of its walls are gone, so it takes a sustained attack (several rockets or shells, a HIMARS salvo, a truck of C4).
- **Phase 5b, toppling.** If the storey that fails is lopsided (one side's walls gone, the other side's standing), the block above doesn't drop straight: it tips over on the standing side's far edge and falls toward the weak side, picking up speed like a felled tree. It lands on whatever is there: the street, cars, people, or the next building, whose walls and floors it breaks where it hits (which can bring that building down too, a chain). Where it meets a protected building or a taller one it stops leaning on it and crumbles. It leaves a long debris field across the street along the line it fell, which blocks cars until the rebuild.

### Structure: how a building stands (shared, `shared/destruction.ts`)

- **Towers are chunks all the way down.** The towers' fixed lower storeys (`fixedParts`, the lobby and lower floors, about 900 static boxes) become ordinary chunks cut by `fracture()` exactly like the upper floors: a wall panel per facade module per storey, slab tiles, partitions. `Platform` / `Chunk.on`, the car-only block and `walkInBase`'s "solid below" meaning go away: every building's destructible part stands on the ground. A plan keeps a `tower` flag for what is tower-specific (lobby planning, the light-partition rule, drawing intact towers in the merged kit city, drawing only the storeys round the camera). Chunk counts: 4,847 today, about 7,400 after (the eight towers go from 1,635 to 4,186). Ids stay `uint16`; the chunk ids after the first tower move (protocol bump).
- **Storey support (towers).** Plain connection is wrong for a tower: one standing wall column would hold up 40 m of building. A tower's storey `s` stands while its **standing wall length is at least `STOREY_HOLD` (about half) of its intact wall length**, door gaps excluded. Partitions are light walls (today's rule): they never count. When a storey falls under that, everything above it fails at once: its partitions, every storey above it, the roof. The slab under it (held by the storey below) stays, and the falling block lands on it. If the block is `STOREY_CRUSH` (3) storeys or more, the storeys below go too, down to the street (progressive collapse). Low-rise buildings and mansions keep today's connection rules, which read well at their size.
- **Lopsided storeys (5b).** For a failing tower storey, take the standing wall chunks' length-weighted centre in plan and compare it with the footprint centre. If it sits more than `TOPPLE_OFFSET` (about a quarter of the half-width) off along an axis, or one whole side's walls are gone, the failure is a **topple** toward the weak side; otherwise a straight drop. The direction snaps to the four axes (the buildings and their mounds are axis-aligned). The weak side's foot crushes down first, so the block hinges on the footprint's edge on the weak side, at the failed storey's floor, starting from a small seeded lean: a scripted fall, not a physics simulation.
- **Deterministic and pure.** The rule is a function of which chunks are standing, so the server, the client's prediction and late joiners agree. Fire (the separate fire-spread thread) weakens buildings by breaking burnt chunks through `sim.breakChunks`, so a burnt-out storey fails by the same rule for free.

### Server (`server/src/combat.ts`, new `server/src/collapses.ts` owned by the room)

- **A collapse is an event, not a stream of loose pieces.** When a storey fails the room records a `Collapse { building, storey, kind: drop | topple, dir, seed, tick, stop }` and broadcasts it. The chunks it takes are marked down at once in `Destruction` (cheap), but the costly per-chunk work (Rapier collider removal, rubble lumps, glass) is spread over the fall: at most about 150 chunks a tick, bottom to top. Measure the worst case (Hotel Maravela, about 1,050 chunks) against the 0.5 CPU tick budget before and after.
- **Crush from the block, not from 16,000 lumps.** A straight drop sweeps the block's footprint down over the fall time: anyone or any vehicle under it as it arrives takes `CRUSH_DAMAGE` (250, owner's rule) once. Per-chunk lumps (`rubble.ts`) stay for small collapses and the debris spilling at the base. A topple sweeps the rotated block: at the tick it lands, everyone and every vehicle in the strip it lands on is crushed.
- **Toppling into neighbours (5b).** The fall is a rigid block turning about its pivot with a felled-tree law (`θ'' = 3g / 2L · sin θ`), a pure function of ticks since the start. Before broadcasting, the server walks the swath to find where the block's top first meets something: a neighbour's roof (from the layout), a protected building, or the ground. That is `stop`. At the landing tick it breaks every destructible chunk inside the block's landing volume (`Destruction.near` over a few boxes along the swath) through the normal `breakChunks`, so a neighbour tower can lose a storey and collapse or topple in turn. The chain is capped (a building already collapsing isn't hit again; at most `MAX_CHAIN` collapse events a second per room).
- **Debris field.** A topple leaves a long heap along the swath (`toppleField(b, storey, dir, stop)`, a pure function like `moundOf`): one convex hull per piece of the swath (so it follows a neighbour's wreck), server collider via `physics.setMound`, the same shape drawn by `CollapseView`. A straight full collapse uses `moundOf`, with a taller cap for towers (about half a metre per storey, up to 5 m) and a foot that spills over the sidewalk. Both block cars; people can climb them. Traffic, police and pedestrians route round a field that crosses a lane or sidewalk (**Traffic round rubble**, below).
- **Heat, rebuild, joiners.** A collapse is the `collapse` crime as today (6 points). Toppling into a neighbour credits the same attacker for what it breaks. The rebuild restores the building and clears its field (and the neighbours it broke rebuild on their own timers). A late joiner gets the chunk state plus each live field (a few bytes each), not the fall.

### Wire (`shared/net`, one schema change with a round-trip test, `full-ci` label)

- 5a: no new message. A straight drop is the chunk stream plus the existing collapse dust; the client groups a building's chunks that fall in one batch into a falling block (below).
- 5b: one new message, `Topple { building u16, storey u8, dir u8, seed u16, start tick u32, stop u8 }`, sent once when it starts and in the join baseline while its field stands. Chunk breaks in neighbours ride the normal stream at the landing tick.

### Client (`client/src/destruction-view.ts`, `kit/kit-view.ts`, `collapse-view.ts`)

- **Drawing an intact tower costs nothing extra**, as today: it stays in the merged kit city until its first damage, then its cell rebuilds with the whole tower in the cell's `ChunkSkin` (today only its upper floors). Its walls are cut off the main thread (`kit/skin-worker.ts`, built for the upper floors in #634); a full tower's cut is about 2.5x bigger, so measure the first-hit hitch on Low and keep it under the 31 ms #634 reached.
- **The falling block shares the skin's buffers.** When many chunks of one building fall together (a storey failure), the skin hides them and a **falling-block mesh** draws them: a new geometry per material that references the same interleaved vertex buffer (no copy, no upload) with its own index listing only the falling chunks' triangles, under its own transform. A drop moves it down with gravity and a seeded wobble, through the ground plane into the dust; a topple turns it about the pivot to `stop`. At the end the block is dropped and debris (the per-tier cap: 80 Low, 300 Medium, 600 High) bursts along the base or along the landing strip. Extra draws only while it falls (one per material, about 8), and no new lights.
- **Dust.** A bigger, longer `fx.collapseDust` for a tower: a column over the footprint and a skirt that rolls out about one building height across the streets, from the smoke particle budget (Low's cap holds it). A topple throws its skirt along the landing strip.
- **Sound.** A crack a moment before a storey fails, then the roar and rumble (existing collapse audio, scaled by mass).
- **Pocket rooms.** Hotel Maravela's and 810 Brickell's lift-reached upper floors evict to the street when their tower comes down (the room is gone until the rebuild).

### Perf on Low (never raise a budget)

- Intact: unchanged (merged kit city, no new draws).
- Damaged tower: the skin draws the tower's chunks instead of the city's slice: same materials, more triangles in that one building (its rooms only within `INTERIOR_RANGE`).
- Falling: about 8 draws for a few seconds, debris capped per tier, dust from the existing particle budget. The draw-call report and the Low frame-time check get a tower-collapse scenario.
- Collapsed: the mound or field (one mesh each, vertex-coloured, no textures) instead of the building: cheaper than the tower it replaces.

### Build order (small PRs)

1. **5a-1 Towers are chunks all the way down**: `fracture` cuts every storey, `fixedParts`/`Platform` removed, `tower` flag, protocol bump; the client draws a damaged tower whole in its skin. Tests: chunk counts, every storey enterable as before, rebuild.
2. **5a-2 Storey support**: `STOREY_HOLD` and progressive collapse in `Destruction.destroy`, tower mound cap. Tests: one rocket never fails a storey; knocking out half a storey drops what's above; the street floor drops the whole tower; server cost of the worst collapse.
3. **5a-3 The falling block and the big dust**: client only. Headless frame sheets of a tower coming down (Low).
4. **5b-1 Topple** (shared rule, server event, codec, the field) and **5b-2 the client fall into neighbours**, with frame sheets of a topple into the next building.


### Fire spreading through buildings (plan, 2026-12-03)

The last open item of phase 3. Buildings catch fire, it spreads room to room and storey to storey, jumps to the building next door, eats the floors until some of them give way, and burns out; the building rebuilds 10 minutes after the fire's last activity like any other damage. The casino and the military base never burn (they have no chunks); neither do the bank vault or the mansions' safes (`Chunk.fixed`).

**Model (shared, `shared/building-fire.ts`).** A building's chunks are grouped into **fire cells**: one per storey per 6 m square of its footprint (a room, near enough), each the union box of its chunks. Cells are worked out from `Destruction.chunks` at runtime, the same on the server and every client, so when towers' lower storeys become chunks (the full-collapse thread) they burn too with no change here. Cells touch their neighbours on the same storey and the ones over and under them; a cell within 8 m of another building's cell (with overlapping heights) can jump to it, less likely the wider the gap. A cell lit at tick T has a fixed heat curve: catching for 12 s, fully alight until 75 s, dying away to nothing at 110 s, then burnt out (no fuel left; it can't catch again until the rebuild). Clients draw from (cell, lit tick), so they need no stream.

**Server (`server/src/building-fire.ts`), once a second:**
- **Spread**, seeded per room: a burning cell spreads with a chance a second scaled by its heat, shared between the neighbours it reaches that way: up 0.45 %, sideways 0.45 %, down 0.08 %, and 0.1 % to each room of the next building across a gap (less with the gap). Over a room's life it lights the floor above about one time in three and a room beside it about one time in three, so a fire usually stays in a room or a few and only now and then takes a storey. (Until 2026-12-07 it was 3 / 2 / 0.5 / 1 % to each neighbour: every fire took the whole building.)
- **Damage** goes through `sim.breakChunks`, so the support model decides what falls with it, and crush, mounds, dust, glass and the rebuild all apply unchanged. While a cell is fully alight, each second each of its partitions gives way with a 3 % chance, each floor tile 0.3 %, each roof tile 0.4 %; exterior walls never burn through. Fire alone brings down at most 15 % of a building's chunks (`FIRE_MAX_DOWN`, plus what the last piece held up): it guts rooms, it never demolishes. Bringing a building down takes explosives. Burnt-through chunks queue and give way one a tick.
- **People:** anyone (players, pedestrians, police, zombies, dogs) inside a cell's box while it is properly alight catches fire through the existing `Combat.ignite` (screaming, running, burn damage). Burning people and cars already spread fire to each other.
- **Rebuild:** fire activity counts as damage for the 10-minute timer, and a building never rebuilds while any cell in it still burns. A rebuild puts out and forgets every cell of the building.
- **Cost:** nothing while nothing burns; once a second a pass over burning cells only (each a handful of neighbours). Measured with a whole building burning: p99 tick cost 0.02 to 0.15 ms, the rare spike (a building's first damage, a big piece taking what it held) the same as a blast's. 487 cells for the city, worked out in about 5 ms at room open; neighbour lists are per building, on its first fire.

**What lights a building:**
- Blasts (rocket, shell, grenade, car or aircraft exploding, C4, mortar, HIMARS) heat the cell they go off in or against: each adds its power, halving every 20 s. The cell catches with a 25 % chance per unit of heat over 1.2 (at most 60 %). One grenade, rocket or charge (power 0.9 to 1) only scorches; a tank shell (1.5) lights a room about one time in thirteen; a second rocket into the same room soon after about one in six, a third or a HIMARS strike about one in three. (Until 2026-12-07 every blast that broke a chunk lit the room 40 % of the time.)
- A Molotov's burning fuel inside a cell or against its wall: a good chance each second it burns there.
- The flamethrower aimed into a building: a few seconds of spraying lights the cell it reaches.
- A burning car or wreck against a wall: a small chance each second.

**Sync:** a `BuildingFire` state message (not a log), sent when the set changes and to each newcomer: every lit or burnt-out cell with its lit tick, 7 bytes each. A late joiner sees fires at the right stage and the burnt-out cells.

**Client (`client/src/building-fire-view.ts`, built), no new draws and no new lights (`lightKeyChanges` stays 0):**
- Flames in the nearest burning rooms (Low 4, Medium 10, High 16, within 160 m; a room in full blaze before a dying one): the Molotov pools' flame sheets (`fire-sheets.ts`, the same single draw, via `ThrowablesView.moreFires`), three fires over each room's floor at seeded spots and one licking out of its facade, plus embers and smoke rolling out of the room (`fx.cellFire`). The effects' shared fire light, where the tier has one, follows the nearest.
- One smoke column per burning building, the nearest ones (Low 2, Medium 6, High 8), from the top of its burning rooms (`fx.fireColumn`): big slow puffs, black at full blaze and greying as it burns out, 50 m and more tall and plain from across the bay.
- A room fully alight bursts the windows round it (server, once per room), so the flames show through.

![A shop ablaze: flames in its windows, smoke rolling off the roof](../reference/destruction/fire-ablaze.png)

![A minute later: the roof burnt through into the rooms, the building next door caught](../reference/destruction/fire-burnt-through.png)

![The smoke columns from across the bay](../reference/destruction/fire-smoke-far.png)

- **Soot** (`client/src/soot-view.ts`): as a room's fire dies down, every standing chunk of it gets a shell a hair bigger than it, near-black and patchy (world-space noise), blackening to burnt out, inside and out, so its windows go dark. One instanced draw for the city, only while anything is sooted; a falling chunk takes its shell, a rebuild clears them.
- **Sound:** the nearest three burning rooms within 60 m join the fire roar (the burning-people loop).
- Debug: `FIRE_AT=x,y,z,seconds` on the server lights the room nearest that point that long after a room opens; `__game.buildingFires`, `__game.soot`.

![Burnt out: the bank's facade blackened round its windows, roof burnt open, the building next door greying as its fire dies](../reference/destruction/fire-soot.png)

**Firefighting:** not in the first cut. A burning building burns out by itself in a few minutes. Later: fire trucks that drive to a fire and hose it down (cells they spray stop spreading and go out), and a hand extinguisher. Water already puts out burning people.

**PRs:** (1) this plan, the shared cells and heat curve, the server fire with ignition, spread, damage and rebuild, and the message; (2) the client view, checked in headless screenshots; (3) polish after looking at it (scorch on burnt-out rooms, sounds).

### Wall scars (level 1, "Scarred", built 2026-12-03)

Until now a hand-gun round that hit a wall left nothing: no dust, no mark. Now (`client/src/wall-scars.ts`, client-only, not synced; every building, the protected casino and base included):

- **Bullet pocks:** where a round strikes a wall (your own as you fire, everyone else's from the server's shot), a dark hole in a ragged pale crater, and a little puff of render dust, chips and now and then a spark (`fx.wallChip`). Not on cars, street props (palm trunks, lamps), the breakable garden walls, open ground or window panes (the glass draws its own holes: `GlassMap.paneAt` + `inOpening`).
- **Blast soot on walls:** an explosion blackens the walls within 4 m with a scorch mark, bigger the closer, aimed at the first bit of solid wall round it (the wall's foot under the windows first).
- A scar on a destructible chunk goes when the chunk falls. The oldest are reused past the tier's budget (pocks Low 160 / Medium 480 / High 1000, soot 24 / 48 / 80). Two instanced draws, only once there are scars.
- `RayHit` now says when a ray met a street prop or a breakable wall panel (`prop`, `wall`).
- Debug: `__game.scars`, `__game.scarRound(from, toward)`, `__game.scarBlast(x, y, z)`.

![Pocks on a pier and soot up the wall from a blast at its foot](../reference/destruction/wall-scars.png)

### Rubble, smoke and rebuild polish (2026-12-03)

- **A collapsed heap smoulders** (`CollapseView.update`, `fx.rubbleSmoke`): when floors come down live, one to three thin smoke columns (by the heap's size) rise out of the mound, at seeded points so every client agrees, for `SMOULDER_SECONDS` (150 s), thinning over the last minute. A rebuild stops them; a joiner catching up on old damage sees none. From the smoke particle budget, no new draws.
- **Rubble takes the building's colour** (`buildingTint` in `kit-plan.ts`): debris lumps from a wall are its paint, some of them the concrete inside (`instanceColor` on the white debris material); slab and roof lumps are concrete. The heap's faces are mostly concrete with a share of painted wall, and the pieces strewn over it mostly painted.
- **The heap is rubble all over**, not a plinth with smooth ramps: one lumpy grid from the foot to the top (`moundGeometry`), following the collision hull within about 0.4 m, its outline wandering a little in and out.
- **A rebuild clears the building's debris** (`DestructionView.restore`): settled lumps used to stay where they lay, inside the rebuilt rooms and through its walls.
- **Debris lies flat** (`DestructionView.tipOver`): a lump on the ground tips over onto a broad face as it slows, and settles lying on it. Thin slabs of wall used to come to rest balanced on an edge, a row of standing crystals across the sidewalk.

![Before: wall debris standing on its edges like crystals](../reference/destruction/debris-on-edge-before.png)

![After: the same blast, the slabs lying flat in a spill](../reference/destruction/debris-lies-flat.png)

- **Mansion first damage is in the server warm-up** (`warmup.ts`): 20 ms cold, about 10 ms warm in the container.
- **A straight collapse's mound never reaches a road:** it stays inside the building's outline plus its slope (checked for every destructible building, 2026-12-03). A toppled tower's debris field does (tower-c2 felled east closes the avenue beside it), so traffic routes round rubble (below). Loose debris is client-only and never blocks anyone.
- **Traffic round rubble** (`server/src/road-rubble.ts`, 2026-12-06): `RoadRubble` reads the standing mounds and fields (`physics.moundList()`) only when `physics.moundsVersion` changes, so the tick pays a compare while the streets are clear. Each block is kept in its lane's frame. Rubble that only narrows a lane (a heap spilling over the kerb) is edged round, like passing a parked car: left into the oncoming lane once it's clear (up to 3.3 m), or right toward the kerb (up to 1.2 m), and back in once past. Rubble no car gets round inside the road closes the lane: drivers pick turns that avoid closed lanes and turns that run into rubble in a junction (with closed lanes pruned like `routableLanes`), routes to goals (the cash truck) are worked out again, and a car already on a closed block stops `UTURN_ROOM` short and turns round onto the lane the other way once it's clear behind (a slow cubic U-turn; a one-way street has none, so it waits and is cleared out of sight). Top-up traffic never appears in rubble. Police plan routes round closed lanes and blocked turns, aim for the nearest open lane to the suspect, and brake for rubble ahead as for a stopped car (then back off and come round). The rebuild clears the mound, the version moves, and every lane opens again. Pedestrians (`pedestrians.ts`, `buried`) mark the sidewalk edges a mound or field lies across, on the same version change: walkers never choose one while there's another way, errand routes go round (`shortestWalks` skips them), people heading into it on their edge turn back, and nobody spawns or is put back onto one. `TOPPLE_AT=building,dir,seconds` on the server fells a tower that long after a room opens (screenshots); `room.knockOutHalfBase`. Tests: `road-rubble.test.ts`.

![Before: a grey plinth-shaped heap, plain grey debris](../reference/destruction/rubble-before.png)

![After: the heap lumpy all over, debris in the building's pale blue, the heap smouldering](../reference/destruction/rubble-smoke.png)

![Close up: the heap's lumpy sides and painted wall pieces](../reference/destruction/rubble-heap-close.png)

![The smoke column from across the block](../reference/destruction/rubble-smoke-far.png)

### Mansions as built

- **Chunks from the houses' own boxes** (`shared/estates/house-chunks.ts`): a house is already a list of solid boxes (`House.parts`), so its chunks are those boxes. Long walls and glass runs are cut into panels about 2.6 m wide, floor slabs into 3 m tiles, and a piece drawn as one shape (an arch, a column, a hip roof: `HousePart.whole`) stays whole. Low pieces on the ground (steps, kerbs, the pool's coping) never fall and stay plain colliders; a chunk standing on one is `footed` (grounded). Palazzo Mare has 802 chunks, Casa Luma 407, appended after every kit building so no other chunk id moved.
- **Support** (`Destruction.unsupportedHouse`): plain connection would let one wing hold up the whole house, so a house uses its own rule. A piece is held by what it stands on (or the ground, or a footed piece), and at most one piece out sideways from that (more if it reached further when whole: Casa Luma's cantilever over the pool). Nothing hangs from what's over it. A piece needs at least half of what it stood on when whole, so an upper wall whose storey is gone isn't held up by the edge of a wing's roof slab. Big pieces (over 30 m² in plan: the roofs' strips) need support under three of their four quarters, are never held from the side, and side-by-side strips under one drawn roof fall together. The result: one rocket blows a hole (about 15 chunks at the portico), and knocking out the ground storey brings the upper floor and the roof down, bar the ends that still reach a standing wing.
- **Furniture:** upstairs it goes with the slab under it; a hanging lamp with the ceiling over it; downstairs, indoors, it is buried with the ceiling over it; outdoors it stays. Solid pieces are fixtures, so their colliders go too. Anything fixed to a wall (wall paint and boards, TVs, surfboards, mirrors, flyers) goes with the wall or partition panel behind it, a lining cut into a patch per panel; strip and string lights, range targets and floor-to-ceiling furniture walls (the gun range's) go with the slab or roof tile over them (`furnitureHold`, `furnitureOwners`, `wallPatches` in `shared/destruction.ts`). Nothing is left floating where its wall fell, and it all comes back with the rebuild.
- **Drawing, no extra draw calls:** each house is still a few merged meshes. `MergeBuilder` keys every piece with its chunk and lays each mesh out in key order; `KeyedIndex` (`client/keyed-mesh.ts`) packs the index with only the standing chunks' runs, so a fallen piece vanishes without rebuilding geometry, and the rebuild puts it back. The shadow proxy is keyed the same way (`concatRuns`), and instanced furniture, paintings and balusters hide per instance (`hideFallenInstances`). Walls and slabs are drawn cut where their chunks meet, with world-space UVs so the texture runs on; trim, a floor's finish and anything not a collider go with the chunk they overlap most (`dressOwner`, `dressPieces`), a drawn roof with its own roof strips, and a piece that touches no chunk with what it sits on (`marePieces`).
- **Everything else is shared with the kit buildings:** debris, dust, rubble and mounds, crush damage, the wanted-level hit, the 10-minute rebuild.
- **Cost:** `new Destruction` about 26 ms in the container with both houses (28 ms before, within noise); a house's first damage works out its neighbours and its intact reach once (about 10 to 20 ms in the container, cold), and each later break costs 1 to 8 ms.
- **The safes never fall** (owner's rule, 2026-12-02): the wall panel each safe is set in is a `fixed` chunk (`Destruction` never marks it; it holds up what stands on it like the ground), so the safe stands alone in the rubble and is cracked as before. The collapse heap stops short of the safe's pad (`SAFE_CLEAR` plus half the heap's slope), so you work it standing on the floor. Server tests bring each house down and crack its safe.
- **Not yet:** client debris lumps can land in front of a safe (they're only for show and don't block it).

![Palazzo Mare: a rocket's hole in the portico, the hall behind it (Low, headless)](../reference/destruction/mansion-hole.png)

![Palazzo Mare after its ground storey was knocked out: the main block down, the wings standing](../reference/destruction/mansion-collapse.png)

![Casa Luma after its ground floor was knocked out: the whole house down, the pool's glass fence standing](../reference/destruction/casa-collapse.png)

### Caffè Lanterna as built

- **Cut like a mansion** (`shared/world/lantern-cafe.ts` `cafeChunks`): its walls, roof slab and glass are the café's own boxes cut into panels and tiles by the mansions' `cutPiece` (76 chunks, after the mansions). It is a bespoke building (`DestructibleBuilding.bespoke`), held up by the mansions' support rule (`ownDrawn`). Its counters, bar, banquette and tables are fixtures that go with the roof over them (`cafeFixtures`, `cafeOwner`); the terrace's tables and planters never fall.
- **Glass:** a pane per glass chunk (`cafeGlass`), so a pane breaks on its own and goes with its chunk.
- **Drawing:** the view's six meshes are keyed (`mergeKeyed`, `KeyedIndex`): every box is cut where the chunks meet and goes with the one it is on, the awning in lengths with the front wall it hangs from, plants per instance. No extra draws.

![Caffè Lanterna: a blast at the west bays, the roof over the room still standing (Low, headless)](../reference/destruction/lantern-cafe-blast.png)

![Through the breach: the room behind it, the rubble on the terrazzo](../reference/destruction/lantern-cafe-room.png)

### The bank as built (the vault never falls)

- **Chunks** (`shared/bank/chunks.ts` `bankChunks`): the bank's parts (`BANK_LAYOUT.parts`) cut by `cutPiece`, appended after the café (265 chunks). Everything in the vault's block (`VAULT_BLOCK`: the vault's walls, the outer walls round it, the bore's collar, the deposit-box walls, carts, bullion table, the mezzanine and the floor slab over it) stays plain colliders; a part that runs out of the block (the north and west walls, the floor slab) is split where it leaves it. Chunks standing on the block are footed.
- **The upper storey is hollow** (it was one closed plaster volume, `isUpperVolume`): a breach shows an empty room under the roof, not a solid block.
- **The heist keeps working:** the collapse heap is kept south of `BACK_WALL_Z + 3`, a clear lane in front of the vault's door, and a test knocks the whole ground storey out, then blows the vault, walks in and bags a cart.
- **Drawing:** `MergeBuilder.cut` cuts every unturned box where chunks meet and keys each piece (`bankPieces`; -1 in the vault's block); turned pieces are keyed by bounds (`bankOwner`, which on the roof falls back to what a piece rests on). Shell, interior, furniture instances, lettering and door leaves all go with their chunk. No extra draws.
- **Known:** roof tiles next to the vault's block can stay up as an overhang (the mansions' support rule lets slabs keep the reach they had when whole).

![The bank: a rocket's hole in the avenue front, the hall behind it (Low, headless)](../reference/destruction/bank-hole.png)

![The ground storey knocked out: the vault's door and wall standing, a clear lane to it, the heap in the hall](../reference/destruction/bank-vault-standing.png)

### Phase 4 as built: towers' lobbies and lower floors

- **Every tower is walk-in from the street.** The eight towers' storeys below `walkInBase` (their lobbies and lower floors) used to be one solid block. `walkInPlan` now plans every storey of a tower: open street doors (one per street front, in the middle, so the corners stay clear for the stair), an open lobby on the street floor (reception desk, sofas round low tables, armchairs, plants; more seating in a bigger lobby), rooms on every floor above it, and one switchback stairwell from the lobby to the top floor. Owner's rule kept: **the lower storeys never break**.
- **Fixed, not chunks** (`fixedParts` in `shared/destruction.ts`, `DestructibleBuilding.statics`): the lower storeys' exterior walls (gaps at the doors, a lintel over each), the slabs under every storey up to and including the floor the destructible part stands on (the stair's opening cut out), and the partitions are static colliders the simulation adds (`physics.addStatic`). Their furniture and stair treads are ordinary fixtures held by the ground. `fracture()` still cuts only the storeys from `walkInBase` up, so chunk counts and the blast/collapse rules are unchanged.
- **The hero towers' lobbies are the walk-ins (2026-12-02).** Hotel Maravela's and 810 Brickell's street doors used to be a Use prompt that teleported you to a pocket lobby south of the map, in front of the real walk-in doorway. Now you walk in through the open doors, and a lift core in the lobby (`Tower.core` in `shared/towers`, a static box beside the stairwell, steel doors on its north face, the floors over them) takes you up to the pocket upper floors with Use; the top floor's lift brings you back down to the core's doors. The pocket lobbies are gone. The street front keeps its canopy and the tower's name over the doorway.

![Hotel Maravela's lobby: the lift core beside the stair](../reference/destruction/tower-lift-maravela.png)

- **Biscayne Mutual Tower is a walk-in (2026-12-02).** The last solid kit block on the mainland (`biscayne-tower`, four storeys of offices, `kind: 'bank'`) is `destructible`. It isn't a tower in the owner's sense (`walkInBase` is 0 for its kind), so it is a street walk-in like the shops: an open door, office rooms and a stair on every storey, and it can come all the way down. Two HIMARS salvos take it to its ground floor. Its chunks sit in layout order, so the chunk ids after it moved (protocol 97).

![Biscayne Mutual Tower breached: offices behind the hole](../reference/destruction/biscayne-breach.png)

- **Far breaches (checked 2026-12-02, nothing built).** Past `INTERIOR_RANGE` a breached walk-in still draws its chunks (walls, partitions, slabs, ceilings), so a hole shows the room's shell and the windows on its far side; only the furniture and room paint are left out. At 36 m on Low (below, enlarged 3x) that reads as a real room, so a fake-room stand-in would add a shader for almost nothing visible. Revisit only if a far breach is seen showing the sky through a building.

![A shop breached, seen from 36 m on the water (Low, enlarged)](../reference/destruction/far-breach.png)

- **Cars see the old block.** A road vehicle meets a car-only box over the tower's footprint (`only: 'cars'`, 3 m tall) and passes the thin fixed walls (`only: 'people'`), so cars scrape along a lobby facade exactly as they did along the solid block and never catch a door jamb. People, shots and aircraft meet the real walls.
- **Falling rubble** from the upper floors lands on that floor or the fixed walls' tops round it, not inside the lobby (`rubble.ts` and `DestructionView.floorAt` count the walls' thickness as part of the floor).
- **Drawing.** An intact tower is still drawn whole in its cell's merged kit city (now with open doors). Its rooms are in the cell's `ChunkSkin` (every tower in the cell, intact or not; only damaged ones have their walls cut there). Fixed surfaces are keyed per storey (`fixedKey(building, storey)` in `kit/interior.ts`), and a tower draws only the storeys round the camera's when the camera is inside it (its own, one up and one down, for the stair), or only the lobby when the camera is within `INTERIOR_RANGE` outside. An intact tower's upper floors draw their rooms the same way when you walk up into them.
- **Far away**, a walk-in building's storefront shows a painted room again (`shop-rooms.ts`, `GlassMap.farRoom`), swapped for the real rooms inside `INTERIOR_RANGE` (`GlassView.setNear`, fed by `ChunkSkin.nearIds`). This covers the low-rise walk-ins too, whose shop windows used to look into an undrawn shell from afar. A tower's broken upper windows still show painted offices until it is damaged.
- **Glass:** a tower's lobby and lower-floor panes are no longer hollow (`GlassMap.hollowFrom`): a round through the lobby glass flies on into the lobby.

![tower-c2 from the street: open lobby doors, the real lobby behind the glass (Low, headless)](../reference/destruction/tower-lobby-street.png)

![Hotel Maravela's lobby: seating across the middle, the stairwell in the corner](../reference/destruction/tower-lobby-maravela.png)

![tower-c2's lobby from its corner: the stair up, reception and seating](../reference/destruction/tower-lobby-stairs.png)

![A lower floor up the stair (fixed rooms)](../reference/destruction/tower-lower-floor.png)

![A blast on the upper floors breaks them as before; the lobby below stays whole](../reference/destruction/tower-lobby-breach-above.png)

### Towers as built (upper floors only)

- **Which:** the eight mainland towers and apartment blocks (`tower-w1`, `tower-w2`, `apartments-w`, `hero-maravela`, `apartments-c1`, `tower-c1`, `hero-810`, `tower-c2`) are `destructible`. `walkInBase` (`shared/world/kit-plan.ts`) gives the first destructible storey: the top third of a tower's storeys, two to four of them (owner's rule: towers lose upper floors only). Everything below stays one solid kit block (its collider is the footprint up to `walkInFloor`), so a tower never comes down to the street. The bank tower, the casino and the base stay as they were.
- **Real rooms behind every upper wall:** `walkInPlan` plans the upper storeys like any walk-in (`plan.base`): rooms, partitions, furniture and a stairwell between them, but no street doors. Hotel Maravela's floors are guest rooms and suites; the glass towers are offices with break rooms and lounges; the others are flats. `fracture()` cuts only those storeys; their chunks carry `on` (the floor they stand on), and that floor counts as the ground for support.
- **Coming down:** a tower's partitions are light walls that hold nothing up, so a rocket only blows a hole, but knocking out a storey's facade all round brings everything above it down onto that floor. The rubble and the mound (`Mound.y`) land on the tower's floor, inside its walls; debris lands there too (`DestructionView` platforms). Crush damage hits whoever is on that floor under the falling floors, not the street far below. The rebuild waits for nobody standing on the floor (players at the tower's foot don't count). Heat and the 10-minute rebuild work as for any building.
- **Drawing (no draw calls while intact):** an intact tower is drawn whole in its cell's merged kit city, exactly as before. When it first takes damage, the client builds its cell again (`CellStreamer.reload`): the kit city draws the tower only up to its destructible floors (`buildCity`'s `lower`, a sliced far shell), and the cell's `ChunkSkin` draws the upper floors cut into chunks, with their rooms (drawn within `INTERIOR_RANGE` of the camera, height included). The rebuild swaps back. Broken windows on an intact tower still show the painted shop rooms; on a damaged one, the real rooms (`realRooms` on the skin's group).
- **Cost:** 3,039 chunks in all (1,619 before); `new Destruction` about 28 ms in the container. Rebuilding a damaged tower's cell used to stall the main thread 90 to 140 ms (headless, Low): it cut the tower's walls along its chunks and worked every walk-in's rooms out again. Since 2026-12-03 (`kit/skin-store.ts`): a tower's first hit has its walls cut in a worker (`kit/skin-worker.ts`, started on first use, 60 KB) before its cell is rebuilt; every building's walls and rooms are kept per building while a cell with a tower is loaded (as views into the cell skin's own buffers, so no extra memory); and `chunkPart` allocates far less (same output, about 1.7x faster). The rebuild now costs 20 to 30 ms on the main thread (city merge and GPU buffers). Without a worker everything is cut on the main thread as before.
- **Debug:** `__game.towers` (each tower's fallen chunk count and whether it is drawn chunked, plus cell rebuilds and their last cost). An e2e server can set off a blast with `BLAST_AT=x,y,z,seconds` (`e2e/tower-floors.spec.ts`).
- **Up to the roof (2026-12-03):** a tower's stair goes on from its top floor to the roof like a low-rise building's: the last flight climbs through an opening in the roof deck into a bulkhead (walls, a doorway off the landing, a cap, all `partition` chunks over the roof) and out onto the roof inside the parapet. While the tower is intact its kit-city roof has the opening cut out of the drawing (`cutOut` in `kit/chunk-skin.ts`, from `buildCity`'s `stairs`), its roof units keep clear of the bulkhead, and the bulkhead is drawn with its rooms whenever its cell is near (`ChunkSkin.writeInterior`). The camera rises up the top flight into the bulkhead (`walkInRoomAt`). The roof's chunks changed, so the chunk ids after the towers moved (protocol 108). The bulkhead's doorway is a door's width (1 m), with a steel frame and a steel door standing open against the wall outside (`door-frame`, `door-leaf` furniture, held by the bulkhead's walls), the low-rise buildings' too.

![tower-c2's roof: the bulkhead and its open door](../reference/destruction/tower-roof-bulkhead.png)
- **Not yet:** the hero towers' pocket rooms reacting when their storey fails, and full tower collapse (phase 5).

![Hotel Maravela breached: hotel rooms behind the hole (Low, headless)](../reference/destruction/tower-breach-rooms.png)

![A hole in tower-c2's upper floors](../reference/destruction/tower-breach.png)

![tower-c2 after its upper floors came down: the mound on the floor they stood on](../reference/destruction/tower-top-collapse.png)

### Phase 2 as built

- **A collapse hurts what's under it** (`server/src/combat.ts` `collapse`). Every piece that falls because its support went (not the pieces a blast hit directly), and whose base is over half a metre up, does `CRUSH_DAMAGE` (250, the owner's number) to everyone on foot under it: players, pedestrians, police and zombies. Vehicles under it take 250 as `crush` damage: a car is wrecked, a Humvee takes 60 %, the tank 30 % (`shared/armor.ts`), so it drives out. The building's attacker is credited. One wall panel knocked out on its own drops nothing on anyone.
- **The police notice** (`shared/heat.ts`): breaking a building is `demolition` (2 points, like wrecking a car); bringing a floor or the roof down is `collapse` (6, like a bank job). Only when a player did it (`sim.breakChunks(ids, by)` carries the attacker; rammed walls credit the driver).
- **Rubble mounds** (`moundOf` in `shared/destruction.ts`): once fallen floors leave enough volume, a collapsed building leaves a heap over where it stood, 0.75 m per storey (0.6 m to 2.6 m), with 1.5 m sloped sides. It's a pure function of which chunks are down, so the server's collider (a convex hull, `physics.setMound`), the client's prediction and the drawn heap (`client/src/collapse-view.ts`, lumpy and strewn with broken slabs, vertex-coloured, no textures) all agree. Cars stop against it; people walk up it. A breach leaves none, and the rebuild clears it. Street-floor furniture under a mound is dropped and hidden.
- **Dust** (`fx.collapseDust`): floors coming down throw up a cloud over the fallen area and a skirt rolling out along the ground, from the smoke particle budget, and shake the camera within 90 m. Joiners catching up on old damage get the mounds without the dust.
- **Stairs to every floor** (`walk-in.ts` `placeShaft`, `flights`): each building with upper floors (deco-w1, deco-e1, deco-e2, shops-s2) has a switchback stairwell in a corner, clear of the street doors: from each floor's landing an up flight runs along the wall to a half landing, and a down flight beside it comes back to the next floor's landing. Risers are at most 0.19 m (the character steps 0.3 m). Every upper slab has the opening cut out (`fracture`), walls close the shaft, and partitions crossing it stop at its walls. The treads are solid furniture held by the landing's slab tile, so a flight falls with the floor it starts from; the street-floor flight goes under a mound. Single-storey buildings have no stairs.
- **Easy to find, and up to the roof** (2026-12-02): the room side of the stairwell and the wall between the flights are balustrades (`stair-rail` furniture: thin bars floor to floor with a handrail, solid for collision), so the flights show from the room instead of hiding behind a wall. A green exit-style stair sign hangs over each landing (`stair-sign`, drawn in the interior soup, no lights, no texture). On the street floor, a partition in front of the stair (the stock room's) opens along the whole shaft. The top flight climbs on to the roof: the roof deck has the opening cut out, a bulkhead (walls, a door off the landing and a cap, all `partition` chunks over the roof) stands on the shaft and falls with the roof and parapet it rests on, and a knee wall across the top flight's far lane keeps you out of the opening. The kit's decorative `roof-stair` prop is dropped for these buildings and the roof units keep clear (`planBuilding`'s `keepClear`); the kit's roof drawing over the opening is cut out (`chunkPart`'s skip). The parapet (0.9 to 1.7 m) is the roof's edge guard, and a jump can vault the low ones.

![deco-w1 collapsing: dust over the fallen floors (Medium, headless)](../reference/destruction/collapse-dust.png)

![The rubble mound it leaves, which stops cars](../reference/destruction/collapse-mound.png)

![The stairwell seen across the shop floor: balustrade, flights behind it, and the sign (Low, headless)](../reference/destruction/stairs-open-sign.png)

![Through the balustrade, from the first floor](../reference/destruction/stairs-balustrade.png)

![The roof bulkhead and its door](../reference/destruction/stairs-roof-bulkhead.png)

![Up the stairwell from the street-floor landing: the up flight, the wall between the flights, and the flight above](../reference/destruction/walk-in-stairs.png)

### Phase 1 as built

- **Every low-rise building is enterable.** Destructible buildings get open doorways (`ground-door-open`, `ground-storefront-door-open`; a building with no street side gets one on its longest side). `shared/walk-in.ts` plans each one from its footprint: floor slabs, rooms about 6 m wide behind partitions with doorways, and furniture by room use (shop shelves and counters, living rooms, kitchens, bedrooms, offices). Furniture collides for people; cars plough through it.
- **Chunks follow the kit grid** (`fracture()` in `shared/destruction.ts`): one wall panel per facade module per storey, slab and roof tiles, partition panels. Blowing a facade panel off shows the real room behind it.
- **Guns don't break walls.** Explosions and rammed vehicles do. Unsupported pieces fall, upper floors included.
- **Rebuild:** `server/src/rebuilds.ts` restores a building 10 minutes after its last damage once no player is within 150 m and nobody is inside, and sends a `Rebuild` message (type 25, protocol 86). Late joiners get only the chunks that are still down.
- **Server cost:** neighbour lists are per building and lazy, and `near()` uses an 8 m grid: a room with all 16 buildings (1,619 chunks) opens in about 19 ms; collapsing deco-w1 takes 0.3 ms.
- **Client:** one `ChunkSkin` per streaming cell (`client/src/kit/kit-view.ts`): the kit shell cut along the chunks, interiors (`kit/interior.ts`, untextured `paint` material, no texture memory) drawn only within `INTERIOR_RANGE` (Low 28 m, Medium 48 m, High 72 m), and a box LOD shell for intact buildings far away. Debug hooks: `__game.breakAt(x, y, z, r)`, `__game.rebuild(index)`, `__game.walkIns`.

![A three-storey Deco building (deco-w1) breached by two blasts (Medium, headless)](../reference/destruction/walk-in-breach.png)

![Inside the breach: slabs, partitions, a bedroom and the shop floor below](../reference/destruction/walk-in-rooms.png)

The first half is for anyone. The engineering appendix at the end is for the threads that build it.

## The short version

- **Yes, but in stages, and low-rise first.** The game already has working destruction for one building (the Mangle Café): walls break into panels, unsupported pieces fall, debris tumbles, and you can walk on the rubble. Every player sees the same thing, including people who join late. The groundwork is real.
- **It doesn't scale as it stands.** Turning it on for the whole city today would make every new room freeze the server for about a fifth of a second, blow the phone draw-call budget, and leave tall buildings as hollow shells with no floors to collapse. Those are fixable, and fixing them is the first phase.
- **Recommended MVP:** the 18 low-rise buildings (shops, houses, garages, the fuel station, the market halls, the café) can be breached and fully collapsed by rockets, tank shells, explosions and cars rammed at speed. A building rebuilds itself about 10 minutes after the last damage, when nobody is watching. Tall buildings get facade breaches only. The casino and the military base stay protected; the mansions follow in phase 2b, once their rebuilds land. Rough effort: **about 6 to 8 thread-days.**
- **Tall buildings collapsing floor by floor** comes second, once floors exist in the model (about 5 to 7 thread-days more).
- **Decided by the owner (2026-12-01):** guns don't break walls; towers lose upper floors and storeys, with full collapse only under a sustained heavy attack; buildings rebuild 10 minutes after the last damage; demolition raises the wanted level; the casino and the military base are protected for now, but **the mansions are destructible**. See "Decisions".

## What exists today

The M1 slice built the full pipeline for one building, the café:

- The café is split into about 90 pieces: wall panels about 2 m square and roof tiles. The split is a pure function of the building's footprint, so the server and every client agree on piece numbers without sending geometry.
- Shooting a panel enough (about 14 carbine hits), a car hitting it fast, or an explosion within 3.2 m breaks it. Whatever is no longer connected to the ground through standing pieces falls too.
- The server decides what broke and sends the piece numbers. A late joiner gets the whole list.
- Each client throws the broken pieces as debris (up to 80 pieces on Low, 300 on Medium), seeded so everyone sees roughly the same tumble. The debris isn't synced and nothing collides with it.
- Fallen pieces leave a low walkable rubble heap. The server's collision and the drawn heap use the same shape.
- The real building art (kit pieces) is cut along the piece boundaries, so a breach shows brick and concrete cores, not grey boxes. Glass near falling pieces breaks.

![The M1 café breach](../reference/destruction/cafe-breach.png)

**Glass everywhere but the casino** (2026-12-02): every window can be shot out. The kit's buildings have grid panes (`shared/glass.ts`); everything the kit doesn't draw has hand-placed panes from `shared/glass-sources.ts`: the mansions' glass walls (one pane per house chunk, so a pane and its wall panel match) and glass doors, Club Lucero's front glass, the café, the base's windows, hangar clerestories, entrances and tower band (`shared/world/base-glass.ts`, which `client/base-view.ts` draws from), and the Lantern Point overlook's balustrade. Panes with no collider behind them (doors, the balustrade) are met by a ray test, `GlassMap.doorsAlong`, in `Combat.round`. A client view opts in by naming its merged glass mesh `<view>:glass` and being `glassView.attach`ed in `main.ts`. Only buildings flagged `unbreakableGlass` (the casino) keep theirs. A new glazed prop: add its boxes to a source in `glass-sources.ts`, cut to chunk or about 3 m panes, and draw the same boxes.

**Breakable walls** (`shared/breakable-walls.ts`, 2026-12-01) are a second, smaller system that already rebuilds: the mansions' street walls and the hedges behind them are runs cut into 2 m panels. A vehicle breaks a panel when its mass times its speed into the wall passes the wall's strength (a Cheetah or a sedan needs about 45 km/h through Casa Luma's garden wall; the tank goes through at a crawl), keeps some of its speed and takes damage by how much the wall took. The server rebuilds a run 10 minutes after its last hit once nobody is within 150 m. What's synced is the broken list (state, not a log), so restores and late joiners need nothing special. Phase 2b can reuse it for the mansions' own walls, and phase 1's rebuild can follow its state-based sync.

What stops it scaling:

| Problem | Measured | Why it matters |
| --- | --- | --- |
| Every building made of loose panels, with no floors or columns | A 42 m tower is a hollow box of 828 panels | Nothing to pancake; the top falls the moment one ring of ground panels goes |
| Building the support map compares every piece with every other | 220 ms per new room for the whole city (6,283 pieces) | The server is single-threaded, so every room freezes while a new room opens |
| A whole tower collapses in one tick | 6.2 ms for the 42 m tower | The server's p99 tick budget is 8 ms in total |
| Destructible buildings are drawn outside the per-cell merged meshes and LOD shells, and cut on the phone's main thread at load | One building today; it doesn't stream | The whole city this way blows Low's 300 draw-call budget and the load time |
| Destruction never undoes | The list only grows | No way to rebuild a building |
| Rubble is a 25 cm slab per piece | — | Fine for a breach; a collapsed shop should leave a real mound that blocks cars |

## What breaks: the damage model

### Four levels of damage

1. **Scarred.** Scorch marks, bullet pocks and chips, broken glass. Client-only decals, except glass, which the server already tracks. Every building, including protected ones.
2. **Breached.** Wall panels and roof tiles blown out, showing the interior and the structure behind. This is what the café does today. Walkable rubble at the foot of the wall.
3. **Storey failure.** Enough of one floor's walls and columns are gone that the floors above it come down: a corner sags and drops, or a whole storey pancakes. The building above keeps its shape as a block until it lands. Needs floors in the model (phase 2).
4. **Collapsed.** The building is a rubble mound with a dust cloud and a smoke column. The mound blocks cars and you can climb it.

### What each building type allows

| Buildings | Count | Scarred | Breached | Storey failure | Collapsed | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Café, shops, houses, garages, fuel station, market halls | 18 | Yes | Yes | Yes | Yes | The MVP set. Low and cheap; a collapse is a few hundred pieces |
| Bank, Club Lucero, apartments | 4 | Yes | Yes | Phase 2 | Phase 2 | Interiors are pocket rooms elsewhere on the map (see "People inside") |
| Office and hero towers (Maravela, 810 Brickell and the rest) | 10 | Yes | Yes | Yes (upper floors built; any storey in 5a) | Phase 5a (drop) and 5b (topple), sustained attack only | The skyline. Decided 2026-12-03: the whole tower can come down, and topples toward a side whose base is knocked out |
| Casino tower and wings | 3 | Yes | Phase 4 | No | No | Bespoke geometry that can't be cut along kit pieces. Also the most expensive art in the game |
| Lantern Point mansions (Palazzo Mare, Casa Luma) | 2 (+2 wings) | Yes | Phase 2b | Phase 2b | Phase 2b | **Not protected** (owner's call). Walk-in interiors built from their own wall and slab boxes, not kit, so they get hand-authored chunks. Waits until both reimagined mansions have merged |
| Military base | 7 | Yes | Phase 4 | Phase 4 | Phase 4 | Bespoke; natural target for war mechanics, so first in line for phase 4 |

### What does the damage

| Source | Effect (recommended) |
| --- | --- |
| Pistol, rifle, shotgun, carbine | Scars and glass only (decided). Today 14 carbine hits break a café panel; phase 1 removes that |
| Melee (bat, sword) | Scars only |
| Car or truck at speed | Breaches the panels it hits (works today). A heavy vehicle at speed can take out a ground-floor corner |
| Grenade, exploding car | Breaches a radius of about 3 m (works today for exploding cars) |
| Rocket (#278) | Breaches about 3.5 m. Two or three rockets into one ground-floor corner of a shop brings that corner down |
| Tank shell | Breaches about 4.5 m and goes through the first wall into the room behind. A few shells collapse a shop |
| Aircraft bomb (later) | Large radius, can fail a storey of a tower outright |

Small buildings come down mostly from the ground floor up: knock out enough of the ground-floor walls on one side and what they held falls. That is what the support check already does, and it reads well.

## How long damage lasts

Rooms already lose all destruction when the server restarts or deploys (which happens most days), so nothing about destruction is saved to the database. Within a running room:

- **Each building rebuilds on its own timer: 10 minutes after its last damage**, as long as no player is within about 150 m (so nobody watches it pop back). If someone stays near, it waits until they leave. The rubble mound goes with it.
- **An empty room resets everything** when the last player leaves.
- This keeps the city playable for a 10-player room over a long session without anyone having to "fix" anything, and it means a fight leaves a visible scar for a while.

Alternatives I considered and don't recommend: never rebuilding until restart (the city ends up a wasteland after an evening of rockets), or visible repair crews and scaffolding (lovely, but a feature in its own right; it could come later).

### Late joiners

A player who joins sees exactly the current state: which buildings are damaged, which panels are gone, which floors have failed, which are rubble. They don't see the fall itself, only the result. That costs under 1 KB at join for the whole city.

## People inside, on top and underneath

- **On top or inside:** when the floor under you goes, you fall. A player standing on a roof that collapses falls with it and takes fall damage, which already exists.
- **Underneath:** when a storey fails or a building collapses, the server sweeps the falling block down over about a second. Anyone in its path takes crush damage (lethal under a full collapse, heavy at the edge) and is knocked down, using the existing knockdown and ragdoll. Cars underneath are crushed and wrecked. Pedestrians and police caught in it die like players do.
- **Pocket-room interiors:** the bank vault, Club Lucero, the tower lobbies and offices and the casino floor aren't physically inside their buildings; they're separate rooms south of the map. When their building is badly breached, everyone in that room hears it and the lights flicker. If the building collapses, everyone inside is thrown out at the street door, hurt, and the door is gone until the building rebuilds. A bank heist in progress fails if the bank comes down.
- **Debris that flies** is client-only and harmless, as today. Only the server's falling blocks and blasts hurt anyone, so everyone agrees on who got hit.

## Debris, dust and smoke

- **Debris pieces:** the café's current approach, kept: the broken pieces tumble and settle, seeded so everyone sees nearly the same fall. Capped per quality tier (80 Low, 300 Medium, 600 High). A collapse spawns its pieces from the bottom of the falling block upward as it lands, so the cap goes where you can see it.
- **The falling block** stays one piece (or a few) as it drops, like the old game's tower collapse. That reads better than 800 loose panels and costs far less.
- **Dust:** a ground-hugging dust wave rolling out from the base on collapse (a ring of big soft billboards), and a puff at every breach. Dust hangs and drifts for 20 to 30 seconds and briefly cuts visibility, which is part of the drama.
- **Smoke:** a collapsed building smoulders with a thin smoke column for a couple of minutes. Burning buildings send up thick black columns (see "Fire spreading through buildings").
- **Sound:** a crack before a storey fails (a warning players can learn), a roar and rumble on collapse, and falling-debris clatter. Credited sources as usual.
- **Rubble mound:** a shaped heap of the building's materials over and around its footprint, about a quarter to a third of the building's height for low-rise. It blocks cars and can be climbed on foot. Phase 3 makes traffic and pedestrians route around it.

## What it costs

### Server (0.5 CPU, 512 MB)

Measured on the whole city with every non-bespoke building made destructible as it works today:

- **Memory:** about 15 MB more per room. Two rooms per server means about 30 MB of the 512 MB. Acceptable.
- **Opening a room:** 220 ms with today's support map. Phase 1 makes it per building and lazy: under 10 ms.
- **A collapse:** 6.2 ms in one tick for the tallest tower. Phase 1 spreads a collapse over many ticks (it should take a second or two to fall anyway), keeping the per-tick cost under about 0.5 ms.
- **Explosions:** finding the pieces near a blast takes 0.06 ms with a linear search over the city. Fine for rockets; a spatial grid makes it negligible.
- **Steady state:** nothing. Destruction costs CPU only when something breaks. Rebuild timers are checked once a second.

### Bandwidth

- A collapse is sent as an event (building, which storey, a seed) plus the list of pieces that fell. Even the worst case today (828 pieces) is 1.7 KB once, and phase 1 sends most of a collapse as a single storey-failure event instead.
- A late joiner gets the whole city's state in under 1 KB.

### Phones

This is the hard part, and the reason the first phase is mostly plumbing:

- **Intact buildings must stay cheap.** They keep drawing from the merged per-cell meshes and far LOD shells. A building switches to its cut-into-pieces version only when it first takes damage, and the cutting runs off the main thread so it doesn't stutter the frame. It switches back when it rebuilds.
- **A cap on damaged buildings drawn in full detail:** about 4 on Low and 12 on Medium. Further damaged buildings show a cheap version: the LOD shell with breaches as dark holes, or the rubble mound once collapsed.
- **Draw calls:** a damaged building costs about as many draws as it has kit materials (about 6 to 10). With 4 on Low that's up to 40, inside the headroom we keep under 300 if nothing else spends it; it needs measuring with the draw-call report before it ships.
- **Frame time through a collapse:** the plan's budget already includes "driving through a collapse" (p95 under 20 ms on Medium). The perf check gets a collapse scenario.

## Phasing

Effort is in thread-days: one focused Claude thread working on that alone. These are estimates, not measurements.

| Phase | What you get | Effort |
| --- | --- | --- |
| **1. Scalable core and low-rise MVP** | The 18 low-rise buildings can be breached and collapsed by rockets, tanks, explosions and rammed cars. Dust, debris, crush damage, rubble mounds that block cars, rebuild after 10 minutes, late joiners see the state. Server fixes (lazy support map, spread-out collapses, rebuild), client switching between intact and damaged versions, phone caps, perf and e2e tests | 6 to 8 |
| **2. Floors and tall buildings** | Floors and columns in the building model, storey failure (corner drop or pancake), breaches into real floors, tall buildings partly destructible, pocket-room occupants thrown out on collapse | 5 to 7 |
| **3. Consequences** | Traffic and pedestrians route around rubble, police respond to demolition (heat), lingering smoke, fire spreading through damaged buildings | 3 to 5 |
| **2b. Mansions** | Palazzo Mare and Casa Luma breach, lose storeys and collapse. Their walk-in walls and slabs become chunks; anyone inside falls or is crushed like any other building; the safes' rooms fail the heist if they come down. Starts after both reimagined mansions merge | 3 to 4 |
| **4. Bespoke buildings** | Breaches for the military base, then the casino wings, each with hand-placed breakable sections (still protected until then) | 2 to 3 each |
| **5. Aircraft and big ordnance** | Bombs, storey failure of towers from the air, full skyline collapse if you allow it | 3 to 4 |

Phase 1 can start once the current building threads have merged (including both mansion rebuilds); it touches the building kit, collision, the snapshot and the server tick, which is why it shouldn't run alongside them.

## Decisions (made by the owner, 2026-12-01)

1. **Guns don't break walls.** Guns scar and break glass; explosives and heavy vehicles do structural damage.
2. ~~Skyline towers lose upper floors and storeys~~. **Replaced 2026-12-03:** every destructible building can come all the way down, towers included, and a tower whose base is knocked out on one side topples that way and can fall into other buildings ("Full collapse and toppling" above). A full collapse still takes a sustained heavy attack.
3. **Rebuild 10 minutes after the last damage**, only when no player is within about 150 m.
4. **The casino and the military base are protected** (scars and glass only) until phase 4. **The mansions are not protected**: they become fully destructible in phase 2b, after their current rebuilds land.
5. **Demolition raises the wanted level** when the player has police on: a breach about like wrecking a car, a collapse about like a bank job. Zombie rooms keep their rule (zombie kills never draw police; demolition still does).
6. **The HIMARS blows buildings up, but not with one rocket** (2026-12-02). One rocket blows a big hole (at most about 60% of the smallest building, under half of most) and never takes the last wall down; a six-rocket salvo on a small building brings its floors and roof down; two salvos level the bigger low-rise ones (the three-storey deco blocks). Its blast reaches `HIMARS_REACH` (1.4x) an RPG's at `HIMARS_POWER` (2.5x), and coming down through a roof its delay fuse also guts the two storeys under the hole (`himarsBurst`). Protected buildings stay protected. `server/src/himars.test.ts` checks every destructible building.

---

## Engineering appendix

### Current code

| Piece | Where | Notes |
| --- | --- | --- |
| Fracture and support | `shared/destruction.ts` | `fracture()` gives wall panels (2 m, 0.3 m thick) and 3.5 m roof tiles per footprint; `Destruction` holds a `Uint8Array` alive flag per chunk, an append-only `order` log, and `destroy()` runs a flood fill from ground-touching chunks within the affected buildings. Neighbours are computed by an all-pairs `touching` test in the constructor (O(n^2), filtered by building afterwards) |
| Simulation | `shared/sim.ts` `breakChunks` / `applyDestroyed`; vehicle `impact` hook | Every chunk is a Rapier cuboid collider (`physics.addChunk`); `removeChunk` swaps it for a convex-hull rubble slab, deduplicated by footprint |
| Damage | `server/combat.ts` | Bullets accumulate `chunkDamage` to `CHUNK_HEALTH` 300; `blast()` breaks every chunk within `BLAST_CHUNK_RADIUS` 3.2 m; cars break chunks over `BREAK_SPEED` |
| Wire | `shared/net/codec.ts` snapshot `chunks: uint16[]`, `MAX_CHUNKS_PER_SNAPSHOT` 1024; `room.takeChunks` streams each player from their own cursor into `order` | Join = replay of the log. No way to un-destroy |
| Glass | `server/room.ts` `breakFallenGlass` | Panes near each fallen chunk break |
| Client art | `client/kit/chunk-skin.ts`, `ChunkSkin` in `kit/kit-view.ts` | Kit shell assembled for destructible buildings only, triangles cut at chunk boundaries (non-indexed soup) and given to the nearest chunk, concrete caps on real cut faces, drawn with index compaction per refresh. Interior dressing never falls. Built once at load, on the main thread, not streamed |
| Client debris | `client/destruction-view.ts` | Custom integrator (not Rapier), ground plane only, seeded by chunk id, pushed along a nearby car's velocity, `maxDebris` per tier in `quality.ts` |
| Old game | `reference/claude-systems/tower-collapse-sim.js`, `tower-collapse-view.js` | Towers rebuilt from slabs, columns, panels and furniture at collapse time; a seeded fixed-step sim; topple versus crush from the server's `lean`; debris lands on a coarse height field. Worth porting the topple/crush logic and the height-field landing for phase 2 |

### Measurements (2026-12-01, cloud container, Node, `CITY` with every non-bespoke, non-open footprint set `destructible`)

| | Value |
| --- | --- |
| Chunks | 6,283 (all `CITY` footprints including the casino would be 10,843; the casino is bespoke and excluded) |
| `new Destruction` | 221 ms |
| `new Simulation` | 200 ms versus 99 ms for today's `CITY` |
| Extra heap per room | about 15 MB |
| `near()` | 60 µs per call (linear scan) |
| Collapse of `hero-maravela` (42 m) by removing its ground row | 6.2 ms, 828 chunks fell |
| Single panel break elsewhere | 0.9 ms (first call, includes JIT) |

Chunk ids are `uint16`; the whole city fits with room to spare even after adding floors (phase 2 roughly doubles chunk counts for tall buildings).

### Phase 1 design

**Shared (`shared/destruction.ts`, split into a folder if it grows):**

- `BuildingDestruction` per destructible footprint: its chunk range `[first, first + count)`, a neighbour table built lazily on first damage from a per-building spatial hash (adjacent cells only), and a `state` (`intact | damaged | collapsing | collapsed`). The whole-city `Destruction` becomes a thin index over these, with a uniform grid (8 m cells) for `near()`.
- `destroy()` returns the directly broken chunks at once. Unsupported chunks don't fall in the same call: the building enters `collapsing` with a queue of support-lost chunks ordered bottom to top, and `step(tick)` releases them at a fixed rate (say 60 chunks per tick, 2 ticks per storey) so a collapse costs a bounded amount per tick. Deterministic, so client prediction of the first break is unchanged.
- `restore(building)`: marks every chunk of a building alive, clears its state, bumps a per-building `version` (uint8). The log becomes per building: `{ building, version, alive bitset }`.
- Rubble: replace per-chunk slabs with a per-building mound once the building passes a damage fraction (say 40 % of chunks): a few convex hulls (one per footprint quadrant) sized from the building's volume (bulking factor about 0.25 of gross volume over footprint plus 30 % spread). Breaches keep today's slabs. Shared so server collision, prediction and drawing agree.
- Damage sources: a `DamageProfile` per weapon in `shared/combat.ts` (`structural radius`, `penetration` for tank shells). Bullets stop breaking chunks (decision 1): `CHUNK_HEALTH` becomes a scar threshold only, and the café's bullet-break tests change with it.
- Kinds: a `destruction` field on `Footprint` (`'full' | 'breach' | 'protected'`), default from `kind`, so the layout decides and bespoke builders opt in later. Keep `destructible` as a deprecated alias until all layouts move.

**Server:**

- `Room` owns a `DestructionSystem` (rebuild timers, crush volumes, pocket-room eviction), added to the room's disposal path (online-ready rule 2).
- Crush: while a building is `collapsing`, each released storey defines an AABB falling over N ticks; players, peds, police and vehicles inside take damage via `combat.hurt` / `damageVehicle` with the building's last attacker credited, and get knockdown. No new physics bodies.
- Rebuild: once a second, for each `damaged`/`collapsed` building whose last damage is over `REBUILD_AFTER` (600 s default, a `Room` option) and with no player within `REBUILD_CLEAR` (150 m), call `restore` and emit a restore event. Nobody may be standing inside the footprint; if a vehicle is parked there, wait.
- Heat: building breach and collapse go through `onCrime` (decision 5), with new `demolish` and `collapse` crimes in `shared/heat.ts`.
- Glass: `breakFallenGlass` keeps working off released chunks. On restore, the room re-arms the building's panes (glass needs a `restore(building)` too).

**Wire (`shared/net`, one schema change with a round-trip test, protocol bump, `full-ci` label):**

- Snapshot `chunks` stays for direct breaks (uint16 ids, as today).
- New event list `buildings`: `{ id: uint16, version: uint8, state: uint8, seed: uint16, storey?: uint8 }` for state changes (collapse start, storey failure, restore). Clients run the staged collapse themselves from the seed, so released chunks don't need sending one by one; the server still sends the authoritative alive bitset of a building when it finishes collapsing, to correct any drift.
- Join: a baseline of every non-intact building as `{ id, version, state, bitset }` (bitset is `ceil(count/8)` bytes; the whole city is 786 bytes if everything were damaged). Replace the log replay and `chunksSent` cursor. Strings stay out of the snapshot (rule 6).

**Client:**

- Intact buildings stay in the per-cell merged kit meshes and LOD shells (`kit-view.ts`, cell streaming). On first damage, `promote(building)`: cut that building's kit shell into chunks in a worker (`chunk-skin.ts` is pure array maths, so it moves into a worker as is), then hide the building's triangles from the merged cell mesh with the same index-void approach `glass-view.ts` uses (`addVoid`), and add a per-building `ChunkSkin`. `demote` on restore. Promoted skins belong to their cell and are freed by the cell's `dispose()`.
- `maxPromoted` per tier in `quality.ts` (Low 4, Medium 12, High 24), nearest first. Beyond the cap, or beyond `lodDistance`, a damaged building draws its LOD shell with a dark breach decal, and a collapsed one draws only the mound.
- Debris: keep `DestructionView`'s integrator; add landing on the rubble mounds (a coarse height field per building, as the old game did). Spawn falling-block debris bottom up so the per-tier cap covers what's visible.
- VFX: a dust-wave ring and breach puffs from the existing `fx.ts` particle path (billboards, a per-tier count), smoke column reuse from vehicle wrecks. Audio cues per state change.
- Everything is owned by the world session and torn down with it (online-ready rule 8).

**Tests:**

- Vitest: per-building lazy neighbours equal today's all-pairs result on every layout; staged collapse releases the same final set as an instant collapse; per-tick release cap holds; restore round trip; rubble mound hull matches between server and client; crush damage inside versus outside the falling volume; rebuild waits while a player is near; codec round trip for the `buildings` list and join baseline; a regression test that opening a room with the whole city destructible takes under 20 ms of destruction setup.
- Server perf (`perf/load.ts`): add a scenario that collapses the largest MVP building during the 16-bot run, and assert tick p99 under 8 ms.
- Playwright: two clients, one fires rockets at a shop until it collapses; both see the same buildings state, the late joiner gets it, both can walk on the mound; a rebuild after a shortened `REBUILD_AFTER`.
- Client perf: the draw-call report and Low frame time with 4 promoted buildings mid-collapse at the perf spawn.

### Phase 2b notes (mansions)

- Built: see "Mansions as built" at the top.
- Safe rooms: if the room holding a safe collapses mid-heist, the heist fails and the safe resets with the rebuild.

### Phase 2 notes (floors)

- Extend `fracture()` with a storey grid from `storeys(h)` (already in the kit plan): floor slab tiles per storey (about 3.5 m), interior columns on a bay grid, and wall panels aligned to storey heights instead of `PANEL`. Support then runs through columns and walls into slabs, so losing the walls and columns of one storey leaves the slabs above unsupported.
- Storey failure releases everything above as one rigid block on the client (topple when the lost bays are one-sided, crush otherwise: port `damageBias` and the topple/crush split from the old `tower-collapse-sim.js`), lands it as a whole, then breaks it into debris on impact.
- Tower pocket rooms (`shared/towers`) map each room to a storey; when that storey is breached the room's windows show it, and when it fails the room evicts.
- Expect chunk counts for towers to roughly double; recheck the uint16 budget and the join baseline (still a few KB).

### Risks

- **Collisions with parallel work:** phase 1 edits `shared/destruction.ts`, `sim.ts`, `physics.ts`, `net/codec.ts`, `server/room.ts`, `server/combat.ts`, `client/kit/*`, `destruction-view.ts`, `glass-view.ts` and `main.ts`. Run it as one thread with nothing else touching the kit or the codec.
- **Rapier static collider churn:** each removed chunk modifies the static broadphase. Measured fine at 828 removals in one call; staged release spreads it further.
- **Merged-mesh hiding:** if a cell's merged meshes aren't indexed per building, `promote` needs per-building index ranges recorded at merge time. Check before estimating phase 1 finally.
- **Visual drift between clients** in debris (already accepted in `docs/PLAN.md`). Gameplay never depends on debris.

### Lazy districts (Miami MI2, 2026-12-11)

A destructible footprint with a `district` is built only when a player comes near its district or something hits it, and freed when the district empties (docs/MIAMI-ISLAND.md, "MI2 as built"). Its chunk ids are `slot << 16 | local` and its building indices `slot << 10 | local`, so the core city's ids never move and the 16-bit limit applies per district, not to the world. On the wire, snapshot chunk ids and Rebuild/Topple building indices are uint32 (protocol 143; the indices were uint16 until Miami's polygon buildings, below). Code that looks a chunk or building up by id goes through `Destruction.chunk(id)`, `building(index)`, `chunksOf(b)` and `loadedBuildings()`; `chunks` and `buildings` are the core's only. Fire cells, window holes, venue props and signs still cover the core only.

### Miami's polygon buildings (F6, built 2026-12-11 server side, 2026-12-12 client side)

Real Miami's blockout buildings (7,837 of them, every one but the heroes) can be destroyed. The model, its ids and its data are in `docs/miami/ARCHITECTURE.md` section 9; this is what is built, what it costs and what is left. The client's side (drawing a cut building, giving its prediction the polygon source) is under "The client" below.

**What a player sees.** A rocket, a HIMARS warhead or a car at speed opens a hole in the wall it hits and nothing else. Gunfire does nothing to a wall. Break enough of a low building and what the hole held up comes down; break half the wall length of a tower's storey band and the tower collapses, or topples toward the side that was knocked out, along one of its own four axes. Whatever a falling piece or a landing tower comes down on takes 250 damage. A toppling tower breaks what it lands on across the whole width of its fall, and stops against a neighbour tall and whole enough to hold it. Ten minutes after its last damage, with nobody within 150 m and nobody inside, the building stands whole again.

**Rules that hold (`server/src/miami-poly-combat.test.ts`, on real buildings in a real `Room`).**
- Explosives and vehicles break walls, guns don't. A player's rocket opens a hole, cuts only the buildings its blast reaches, and counts as demolition for the police. A rifle's magazine and a pistol's into a wall cut nothing and break nothing.
- One HIMARS rocket does not level a building, a small one included: on a facade or through a roof it does a lot of damage and leaves the building standing. A blast's reach into a polygon building is capped by that building's size: at most 0.35 of its shorter side in its own frame (`POLY_BLAST_SHARE`), never under 0.75 m (`POLY_BLAST_FLOOR`, so the wall piece a rocket bursts 0.25 m short of still breaks), applied where an explosion gathers a polygon building's chunks (`Destruction.near(..., blast)`, from `combat.ts` `blast` and the HIMARS delay fuse). A building's shorter side over 12.8 m takes a HIMARS's full 4.48 m. A car's impact, a topple's landing and the core city's and districts' buildings take the whole radius, as before. The collapse rules are unchanged (connection, `hangingWalls`, `storeyWalls`): what the hole held up still comes down, and in the sample below it never took the rest of a building with it (the most any lost is in the last column). Measured on the real blockout (one rocket 0.5 m outside the middle of a building's +u wall at 1.5 m, every 7th destructible building, 600 in all; "levelled" is no roof tile left up or over 90% of its chunks down):

  | Longest side | Buildings | Levelled before | Levelled after | Most down after |
  | --- | --- | --- | --- | --- |
  | under 8 m | 12 | 10 | 0 | 33% |
  | 8 to 12 m | 43 | 5 | 0 | 35% |
  | 12 to 20 m | 151 | 0 | 0 | 27% (47% before) |
  | 20 m and over | 394 | 0 | 0 | 19% (30% before) |

  Over every destructible building under 12 m (`shared/poly-blast-reach.test.ts`, each wall and the roof in turn, and every 20th bigger one): a rocket at any wall leaves some roof up and at most 60% down, except that a kiosk with two roof tiles hit at their seam loses both (half its chunks down); through the roof it guts the room under it and at least a third of the walls stand (a shed under 5 m across keeps at least one). More rockets still finish a small building: of the 233 under 8 m, 227 are levelled by four rockets, one at each wall, and 230 by six (the four and two through the roof); of the 559 from 8 to 12 m, 369 by four and 483 by six (the rest, mostly long and narrow, need rockets along their length). Before, one rocket levelled 185 of the 233. `server/src/miami-poly-combat.test.ts` fires `himarsBurst` at a 3.6 x 3.9 m building in a real Room: one leaves it standing (it brought all 12 chunks down before), four level it.
- A wall piece blown out upstairs kills whoever is under it. A piece that falls from above wrecks the car under it and dents the tank, measured in the piece's own turn. Nobody standing clear is hurt.
- A tower knocked out on one side topples that way. A player and a car under its landing are crushed, at the edge of its swath as in the middle. A lower neighbour in the way is cut only when the block reaches it, and breaks there.
- A late joiner's baseline carries the fallen chunks and a standing topple. A zone that goes to sleep with damage tells everyone the rebuild.
- `MIAMI_DESTRUCTION=0` (room option `miamiDestruction: false`): nothing is ever cut, and the Hello says so.

**Lazy, with a hand-over.** Nothing of a building exists until its first hit. Then it is cut (its fracture, its table), and its chunks' colliders go into the physics 250 a tick (`POLY_COLLIDERS_A_TICK`), nearest the hit first, the first 250 in the tick of the hit. Until the last is in, the building stays in its tile's shared collider part, so it is solid everywhere at every tick; the hole opens when the hand-over ends, at most `ceil(chunks / 250) - 1` ticks later (four ticks, 133 ms, for the biggest building). In that time the chunk colliders already in overlap the prism, which no query can tell from solid once. A piece that falls before its turn gets no collider. A vehicle's hard hit ends the hand-over of the building it hits in that tick, because the car goes through its hole in the same tick. All of this is in `Simulation` (`shared/sim.ts`), paced by the simulation's clock, so a client's prediction does the same (`shared/poly-handover.test.ts`).

**Lifecycle (`server/src/miami-zone.ts`, `rebuilds.ts`; `server/src/miami-poly.test.ts`).**
- The zone gives the simulation the polygon source (`@game/shared/miami-poly`, a lazy import beside the blockout) and its `BlockoutColliders` once it is awake with the blockout loaded.
- Going to sleep, and on dispose: the physics zone is freed first, every cut building is stood up and freed through the room's rebuild (one Rebuild message, every reader of the destruction log moved), then the source is taken away. Asleep, `Destruction.polyCounts` is all zeros, no polygon collider is left, the colliders' exclusion set is empty, and a second wake makes the same meshes as a fresh one.
- Rebuild: the room's 10 minute rule covers them (`footprintPoint` puts the players into each building's own frame). A rebuilt building's table is freed.
- Per-tile residency (F4 #1572): the zone holds the shared collider parts only of the 256 m tiles within 600 m of a player. A cut building's chunk colliders, its table and its place in the exclusion set are not a tile's: they stay when its tile is freed and go only with its rebuild or the zone's sleep. The tile's parts come back without it; a rebuild while the tile is out makes nothing, and the tile then loads whole. A building hit in a tile that is out (a long shot) is cut all the same. A tile freed in the middle of a hand-over takes the prism with it; the chunk colliders still to come go in at the same pace, and until then that building is solid only where they are in, in a tile nobody is within 856 m of.
- Sweep: every 5 s the zone frees buildings something cut but did not break (a blast that only reached their footprint).
- Cap: at most 48 damaged polygon buildings a room (`MIAMI_POLY_CAP`). Past it the one damaged longest ago is rebuilt early, whether or not anyone is watching, but never round someone standing in it (the next oldest goes instead). At the 340 KB of heap a big damaged building holds, 48 are about 16 MB; a block of small and middling ones measured about 200 KB each.
- The server's warm-up cuts, breaks and rebuilds two made-up buildings (`primePoly`, none of Miami's data loaded) so the process's first real hit is not V8's first.

**Headless triggers.** `BLAST_AT=x,y,z,seconds` and `TOPPLE_AT=building,dir,seconds` (server env, read in `main.ts`) work on Miami's buildings. `BLAST_AT` takes several blasts separated by semicolons (`x,y,z,s;x,y,z,s`), each going off once by the same rule. At a point in Miami, or for a blockout id, the seconds count from the moment a player's arrival wakes the zone, since nothing can be hit while it sleeps. `TOPPLE_AT=bk-w294683622,0,10` knocks out the base band's walls on the building's own +u side (0 +u, 1 -u, 2 +v, 3 -v) until a little over half their length is gone; dir 4 instead wears 62% of the base band's wall pieces evenly all round, so the tower comes straight down (the storey drop). Each goes off once a room. `REBUILD_AFTER=seconds` shortens the ten-minute rebuild (a player must still be in the room, more than 150 m off: an empty room doesn't tick). The screenshots' buildings are named places: `?at=miami-blast-lowrise`, `miami-blast-diagonal`, `miami-blast-midrise` and `miami-blast-tower`.

**Measured (2026-12-11, a 4-core cloud dev box; Render's 0.5 CPU is about three times slower).**

First hit, a HIMARS rocket on the wall, the tick of the hit (`pnpm --filter @game/server perf:first-hit`; "before" is every collider at once, the all-pairs neighbour pass and hulls):

| Building | Chunks cut | Before | After | Hand-over after it |
| --- | --- | --- | --- | --- |
| typical low-rise (two storeys, 158 chunks; the blast also cuts its neighbour) | 452 | 4.4 ms | 3.4 ms | 1 tick, 0.9 ms |
| 30 m tower | 621 | 5.1 ms | 3.0 ms | 2 ticks, 0.9 ms each |
| 54 m tower of 1,000 chunks, and its neighbour | 1,651 | 15.2 ms | 7.0 ms | 6 ticks, 1.4 ms |
| 77 m tower, 208 clipped tiles | 1,000 | 9.6 ms | 4.2 ms | 3 ticks, 1.5 ms |
| 164 m tower, the slowest fracture | 997 | 22.2 ms | 12.9 ms | 3 ticks, 3.2 ms |
| the most clipped tiles (349) | 956 | 13.2 ms | 4.8 ms | 3 ticks, 3.5 ms |
| the most chunks, 153 m | 1,017 | 17.4 ms | 9.5 ms | 4 ticks, 2.1 ms |

- The process's first hit: 31 ms without the warm-up's prime, 7.5 ms with it. The prime itself is 160 ms at boot.
- What changed the numbers: the hand-over (a slice is 250 colliders, about 7 microseconds each), the neighbour pass by cells for buildings of 256 chunks or more (a 1,000-chunk building: 2.3 to 3.4 ms down to 0.7 to 2.1 ms, the same lists in the same order, `shared/destruction-neighbours.test.ts`), and clipped tiles given to Rapier as convex meshes instead of hulls to search for (0 to 33% less a collider, `shared/poly-clipped-colliders.test.ts`).
- Not in those numbers: the physics refresh at the next query. With Miami awake (38,500 colliders) it is 0.5 to 0.8 ms after colliders were only added, and 2 to 3.5 ms in any tick in which a collider was removed (a piece fell, a building left its shared part, a rebuild). That is Rapier's own cost, the same for the kit's buildings.

A bombardment (`pnpm --filter @game/server perf:bombard`): the production population, the zone awake, 20 explosions a second for 10 s (every fourth a HIMARS warhead) on the 13 real buildings round a 30 m tower, the tower toppled a third of a second in.

| | Mean | p99 | Worst |
| --- | --- | --- | --- |
| zone awake, nothing happening | 0.74 ms | 1.66 ms | 1.78 ms |
| the process's first bombardment | 2.42 ms | 19.1 ms | 27.1 ms |
| the same block again | 2.04 ms | 10.8 ms | 15.7 ms |
| the 18 s of rebuild after the first | 0.79 ms | 2.9 ms | 10.8 ms |

- 15 buildings cut (2,579 chunks), 1,411 chunks down, one topple of 609 chunks (9 to 12 ms in its tick). The worst ticks are first hits: a blast that cuts a building and breaks it, and the two refreshes round it.
- Heap: 120.9 MB before, 124.2 MB with the 15 cut (about 200 KB a building), 122.0 MB after the rebuild. Colliders: 38,547 before, 40,327 at the peak, 38,547 after. In an empty room over eight passes (`PERF_QUIET=1 PERF_PASSES=8`) the heap after each rebuild rises about 2 MB over the first four and then holds within 0.1 MB a pass.
- `perf:miami` (three alternating runs each of before and after, 15 s a phase): the room idle and awake are within noise of before (awake mean 0.56 to 0.76 ms before, 0.58 to 0.63 ms after); the heap is 0.3 MB up idle and 0.7 MB up awake and after sleep; the fill is unchanged.
- After the merge with per-tile residency (F4 #1572; 2026-12-12, the same box on a noisier day: identical runs differ by half): the awake zone holds 35 ground colliders and 87 building meshes round one player where it held 5,112 and 1,261, so the room's colliders are about 32,400, not 38,500. `perf:bombard`, two runs: the first bombardment mean 2.5 and 2.9 ms, p99 13.7 and 16.9 ms, worst 25.5 and 20.7 ms; the same block again mean 2.4 and 3.2 ms, p99 15.4 and 14.4 ms, worst 17.3 ms; quiet 0.86 and 1.05 ms. Its leak check now counts the room's colliders less the zone's own, which load and free per tile as the watcher walks off. `perf:miami` awake, alternating runs: 0.85 to 1.23 ms merged, 0.79 to 1.25 ms on main, 0.61 to 0.91 ms on this branch before the merge. `perf:first-hit` is as in the table.
- `pnpm perf:server` fails its 2 ms / 4 ms budget on this box before and after alike: mean 2.39 to 2.65 ms and p99 4.5 to 5.8 ms before, mean 2.53 to 2.63 ms and p99 4.8 to 5.3 ms after. `rebuilds.test`: 7 tests, 17.5 s before, 14.3 s after.

**The client (2026-12-12; `client/src/miami/miami-poly-mesh.ts`, `miami-poly-view.ts`, `miami-blockout-view.ts`, `client/src/poly-session.ts`, `destruction-view.ts`, `collapse-view.ts`).**
- **Prediction.** The Hello's `miamiDestruction` goes to the client's `Simulation`. While it is on and the blockout is loaded and the player's prediction holds the Miami zone (or the blockout is drawn), the client imports `@game/shared/miami-poly` (never in the entry chunk; `entry-chunk.test.ts` follows the subpath) and gives the simulation the source and its `BlockoutColliders` (`setMiamiPoly`); the chunk ids kept aside meanwhile come back as old damage (heaps, no debris thrown). Leaving Miami, a server that says off, and the end of the world session take it away again, polygon buildings first, then the view: afterwards no table, chunk, collider or mesh is left (`window.__gameLeft.miamiPoly` after leaving a room, all zeros). A car driven into a Miami wall is the shared impact path's (`Simulation`'s hard hit, which ends the building's hand-over in that tick), in the prediction as on the server; this was not driven in a browser. Every 5 s the client frees buildings a blast cut but did not break, as the server does.
- **Old damage is handed over at once.** What was down before the client had the source (the join's state, ids kept aside while Miami was far) is cut at install, and the chunk ids of the join's first snapshots with the source already in count the same: their buildings are not handed over 250 colliders a tick (with 48 damaged buildings of about 1,000 chunks that was about 190 ticks of solid prisms where the server has holes, and a walk into one snapped back) but caught up on at once, nearest the player first (`PolySession.catchUp`, `Simulation.rushPolyHandover`), for up to 30 ms a frame, the player held by the Miami load hold until it ends (`miamiHold`). Measured here: 48 damaged towers over 50 m (39,374 chunks, 34,530 colliders left after install's first slice) take about 225 ms in all, so they are caught up on in 8 frames (the install frame 148 ms, of which about 110 ms is cutting the 48 buildings, as before; then 30 to 41 ms a frame); the building the player stands at goes first, so a late joiner walks through a hole in the first tick (`poly-session.test.ts`). Live damage keeps its slices, but the client points them at its player (`Simulation.polyFocus`): the building nearest it is handed over first. The server never sets a focus (oldest first, as before).
- **A Topple for a building the client cannot cut yet** (no source, or its blockout not loaded) is kept (`PolySession.topple`: the simulation keeps the topple, the session its message) and started when the source arrives; if its landing tick has passed it lands at once. A rebuild of a building the client never cut forgets it.
- **The massing lets go of a cut building** (`MiamiBlockoutView.setCut`): each tile's merged mesh records its buildings' runs of the index; a cut building's run is written over with zeros (triangles of no area) and written back at the rebuild, with no tile rebuilt. A tile built while one of its buildings is cut leaves it out the same way. The swap happens in the frame the cut mesh is ready, so there is no frame with neither or both.
- **The cut building** is one mesh on the massing's own material (`polyMeshBuild`, three vertex buffers, an index of its own): every wall piece's outer face on the outline in the massing's tone and shade by height, down to the massing's foot; every roof tile's top in the roof's shade; inside, plaster on the walls' inner faces and the partitions, concrete floors, ceilings, a floor on the ground, and broken concrete on the edges a fall uncovers. Each chunk owns two runs of the index: its shell's (outer faces, roof, the walls' inner faces, the walls', roofs' and floors' broken edges) and its interior's (floor tops, ceilings, partitions and their edges); the index is every shell run, then the floor on the ground and every interior run. What stands is packed to the front of a live index at each change (`polyVisible`) in the same order, so the shell is a prefix of it.
- **The interior's light.** The material lights every face with the whole open sky (blue); a room sees the sky only through its openings, so the first screenshots' rooms (70 to 75% albedo plaster) rendered paler and bluer than the shaded facade round them, a hollow tinted box. The tones are now about 40% albedo for walls, 34% for floors, 31% for ceilings (warm), and the room's light is baked into the vertex colours (`occlusion`): 55% of the sky's at the outline, half that 10 m in (by distance from the prism's outline), 16% less at the top of a wall, and tinted warm by which way the face looks (floors most, since they see most sky), as light bounced off a room's own floor and walls is. Broken edges are concrete grey. No light, texture, shader or download is added; `lightKeyChanges` stays 0. A hole now reads as a dim cavity in a sunlit or shaded wall, by day and night, on Low and Medium (screenshots under `F6-destruction/`).
- **Far off, the shell only** (`MiamiPolyView.range`, every frame): past 150 m from the camera to a cut building's bounding sphere (`SHELL_FROM`) its draw range is the shell prefix and it casts no shadow; it is whole again inside 130 m (`SHELL_BAND`). The walls' inner faces stay in the shell so a far hole shows a dim wall, not the sky through the building. A broken edge is drawn only while the chunk it lay against is down (`PolyMesh.faces`, found at build time by probing a hair past each face), so a standing wall's seams show nothing. Nothing inside lies in an outer face's plane or past it (`Outer.settle`; the first screenshots showed such faces through the walls as dotted lines), and the floor on the ground stops 0.17 m inside the outline. Built off the frame: 2 ms a frame, nearest the camera first, 24 chunks between yields; a fall that needs the mesh at once finishes it in that frame.
- **Falling.** A failed storey's block and a topple are a second index over the same vertex buffers (`MiamiPolyView.fall`), dropping or tipping about `toppleHinge` in the building's own frame; the debris view's hinge, block and landing use `toppleBlockOf`, `toppleHinge` and `toppleMoveOf`, and heaps, mounds, debris fields, dust boxes and smoke vents honour `yaw`. Debris takes the massing's tone. Their rubble heaps are drawn as low lumpy heaps of broken concrete with one to four tilted slabs lying in each, in a mesh of their own on the mounds' material (`lumpyHeap`, one draw while any lies), not the kit's pale tiled slab. A lumpy heap is 30 to 336 triangles (a grid of 3 x 3 to 12 x 12 cells, two triangles each, and one to four slabs of 12; the flattened block below averaged 105), against the kit's hull of 10. They are bounded: the first heaps laid are lumpy until 30,000 triangles (`HEAP_TRIANGLES`); every later one is the plain hull the kit draws, in broken concrete with a little of the building's tone (`plainHeap`), and a heap keeps what it was drawn as while it lies (a rebuild's freed budget goes to heaps laid after it). Measured on perf:bombard's block flattened (every chunk of the 14 buildings within 90 m of the 30 m tower down, 2,478 chunks): 1,251 heaps, which all lumpy were 131,664 triangles and 180 ms to build in one frame; now 274 lumpy and 977 plain, 39,758 triangles, 64 ms. Each heap's triangles are made once and kept with it; the mesh is joined from them at most once a frame, in the frame heaps came or went (`destruction-view.test.ts`).
- **Scars.** A blast's soot (and a pock) reaches the client before the chunk ids that cut the building, so it is laid on the whole prism with no chunk. When the building is cut here (`sim.onPolyWake`), every chunk-less scar on it (within 0.12 m of its outline, `polyScarChunk` in `wall-scars.ts`) is bound to the wall piece it lies on (the nearest whose turned box comes within 0.12 m: the massing's outline is up to 0.1 m off the fracture's) or dropped if it lies on none, so the piece takes it when it falls; one laid on a cut building while its prism is still what a ray meets is bound the same way, and not laid at all over a piece already down. A cut and a fall in one message work, since the cut comes first (`wall-scars.test.ts`).
- **Debug.** `__game.miamiPoly`: whether the server allows it, whether the source is in, each cut building (id, chunks, down, handing over, toppled), what the destruction state holds, topples kept, the meshes (count, pending, triangles, each building's), build timing and how many buildings the massing has let go. `__game.showMiamiPoly(false)` hides the meshes for measuring.

**End to end (`e2e/miami-destruction.spec.ts`, heavy group 6; about 7 minutes on a 4-core box under SwiftShader).** Real clients in browsers of their own, on servers of the spec's own (`BLAST_AT`, `TOPPLE_AT`, `REBUILD_AFTER`; positions from the `miami-blast-*` places, no coordinates in the spec):
- *Blast sync, walk through, late joiner.* Two players at `?at=miami-blast-lowrise`. Before the blast a walk square on into the wall stops at it (never past its plane). The server's blast (half a metre off the wall's middle, 1.5 m up) cuts the low-rise on both screens: the same building and the same chunks down, handed over, drawn by its own mesh, let go of by the massing, `lightKeyChanges` 0. One player walks in through the hole about 13 m, its distance past the wall's plane never stepping back more than 0.1 m (no snap back), and the other sees them there within a metre. A third player who joins afterwards has the same cut and the same chunks down and walks through at once, and the first sees them inside.
- *Rebuild.* Two of them rejoin at `miami-blast-tower` (680 m off) and see the low-rise cut; the third leaves for the home screen (`__gameLeft.miamiPoly` all zeros, `view: false`). With nobody within 150 m it stands up on both far screens (`cut` empty, `massingCut` back from 1 to 0, no mesh), and the third, back at the low-rise, is stopped by its wall where the hole was.
- *Topple.* Two players at `miami-blast-tower`, the tower knocked out on its +u side 40 s after the zone wakes: on both it is toppled, more than half its chunks down (all 621 in the runs so far), no topple kept back, nothing still falling, a mound laid, the same state on both; a late joiner sees the same and a mound; leaving frees everything on all three.

**Client, measured (2026-12-12, same box; the browser numbers are headless Chromium on SwiftShader).**

| Building | Chunks | Triangles (all faces) | Drawn when first cut | Mesh build (Node, median of 9) | Vertex + index bytes |
| --- | --- | --- | --- | --- | --- |
| typical low-rise (two storeys, 22.8 x 14.3 m) | 158 | 1,770 | 624 after a rocket's hole | 7 ms | 170 KB |
| 30 m tower | 621 | 7,172 | | 26 ms | 690 KB |
| 54 m tower | 1,000 | 11,424 | | 26 ms | 1.1 MB |
| two towers on a podium, 108.7 m | 861 | 9,952 | | 31 ms | 955 KB |

- In the browser the build is spread over frames, 24 chunks a step and 2 ms of steps a frame. Six low-rises of 67 to 294 chunks took 4.4 to 14.6 ms each in all, and the longest single step was 3.6 ms (the first build of a session, before the code is warm, measured 6.5 ms once). A storey failing or a topple before the mesh is ready builds it at once, in one go: up to the whole figure in the table.
- Low, WebGL2, looking down from 30 m over a South Beach block: 101 draws and 158,900 triangles with nothing cut; 118 draws and 188,500 triangles with six buildings holed (4,068 triangles drawn of theirs); 107 draws and 181,000 with those six meshes hidden. So the six meshes are 11 draws (one each, five more in the shadow pass) and 7,500 triangles, and the debris, heaps and scorch marks of seven blasts the other 6 draws and 22,100 triangles. `lightKeyChanges` stayed 0.
- Medium (headless Chromium on SwiftShader), the same view: 185 draws and 299,500 triangles uncut, 203 and 377,300 with the six holed, 191 and 369,200 with their meshes hidden: 12 draws and 8,100 triangles for the six.
- The worst case, 48 cut buildings in view (`MIAMI_POLY_CAP`): 48 draws, and up to 48 more in the shadow pass for those inside the shadow's reach. Low-rises at about 700 to 1,400 drawn triangles each add about 50,000 to 130,000 with their shadows. 48 tall towers at about 5,000 drawn each would add about 480,000; past 150 m they now draw their shells, about 38% of it with no shadow pass (below), about 90,000.
- Shell against whole (2026-12-12, after the interiors and the distance rule; Low, WebGL2, SwiftShader; the 30 m tower holed twice and four Brickell low-rises holed, the scene's draws and triangles with the poly meshes shown less hidden): from 40 m off the tower, 2 draws and 4,980 triangles before and after (the tower whole and its shadow, the low-rises out of view). From 220 m off, 6 draws and 8,194 triangles before (5,704 drawn and the tower's 2,490 again in the shadow pass) and 5 draws and 2,280 triangles after (shells only, no shadow). The tower alone: 2,490 drawn whole, 948 as its shell; the low-rises 262 to 486 as shells against 598 to 1,198 whole. On Medium the near view measured the same 4,980; the far view's totals were still moving while Medium's tiles loaded and are not reported. Unit tests: `miami-poly-view.test.ts` (the shell is a prefix of what stands and holds every standing outside face, partitions and floor tops are never in it; the switch with its band and the shadow).

**Limits and what is not built.**
- **The cap rebuilds early, even in view.** Past 48 damaged buildings a room (`MIAMI_POLY_CAP`) the one damaged longest ago is rebuilt at once, whoever is looking at it (only someone standing in it saves it). And the zone going to sleep (60 s with nobody near Miami) stands every cut building up, whatever the 10-minute timer says of each.
- **Several first hits in one tick are not budgeted.** Each first hit fractures its building in the tick of the hit, and nothing spreads several over ticks: a salvo across several towers can cost 100 ms or more in one tick on Render (about three times this box's 3 to 13 ms each). Buildings a blast cut but did not break hold their tables until the zone's 5 s sweep, which is all that bounds them.
- **Acceptance criterion 2 of the ticket is met dynamically.** A destructible building is in its tile's shared collider part (and the tile's merged massing) while it stands whole, and leaves it when it is cut (at the end of its hand-over); it is not kept out of the shared part from the start.
- A cut building's outline is the fracture's, up to 0.1 m off the massing's: its walls move by that much at the moment it is cut (measured on screenshots: under one grey level of colour change on the standing walls).
- Small roof and floor slivers the fracture drops (under 0.3 m²) are holes in a cut building with diagonal walls, visible from above before anything falls.
- Heaps and debris assume the building stands at height 0 (the datum); `?groundtest`'s hill draws the massing on the hill and the cut building at its physics base.
- Interiors are flat colours (no textures, no furniture), and the same on every tier.
- The interior's warm tint is baked for the sky's light; where the sun falls through a hole onto an upper floor, that patch reads warm brown rather than grey. The floor on the ground takes a floor's warm tint while a floor or roof stands over it (barely tinted, it rendered a saturated blue in shade, like water) and is repainted concrete grey once none does, since it then lies in the sun (`padColour`, repainted by `MiamiPolyView` when the last floor over it falls or stands again); a building half down keeps the shade tint, so the part of its slab in the sun reads warm. A polygon building's thrown lumps show the darker broken concrete of its heaps (`HEAP_CONCRETE`), not the kit's pale core, which read as blocks of ice on a plain pale massing; in shade they still read cool grey.
- The Playwright spec (`e2e/miami-destruction.spec.ts`, above) covers a blast, a topple and a rebuild; a car driven into a Miami wall is still not driven in a browser.
- On Render the worst first hits are near a whole tick: the 164 m tower's fracture alone is 8.5 ms here, so about 25 ms there, once per building per rebuild. The fracture is not sliced.
- A hole in a building of more than 250 chunks opens up to four ticks after the blast.
- A polygon toppler does not see the kit's buildings as obstacles or break them (none stand in Miami but the local test block), and a kit toppler does not see polygon buildings.
- A topple's obstacles are the neighbours' real outlines clipped to the strip the tower falls along; what is left of an outline inside the strip under 0.01 m² is ignored.
- Fire cells, shot-out window holes, venue props and the heroes are not covered (MI14).
- The far proxy still shows a collapsed building whole from beyond the massing's range.
