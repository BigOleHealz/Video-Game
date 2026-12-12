# Hero facade records (MI5)

Real Miami's landmark hotels are hand-written **facade records**: one JSON file per hero in `assets/miami/facades/<key>.json`. The Deco kit (`packages/client/src/miami/deco-kit.ts`) builds each record on the hero's real footprint (`assets/miami/buildings.json`, read by `buildingId`; outlines are never edited or scaled), and `deco-heroes-view.ts` merges every hero into one mesh per material inside MiamiView's lazy chunk. `pnpm --filter @game/miami hero-footprints` writes `assets/miami/hero-footprints.json`, a 1 KB copy of the heroes' entries in buildings.json with outlines made packet-local, and `shared/world/miami/hero-data.ts`, the records (without `provenance`, `refs` and the `"frame": "packet-local"` label every committed Miami data file carries, #1644) and those footprints as one generated module: the hero view and the colliders both read that module (lazy subpath `@game/shared/miami-heroes`), never the JSON files, since game code reads no Miami source file (`read-by-id.test.ts`); `tools/miami/src/facades.test.ts` fails while it differs from buildings.json. Adding a hero is adding its JSON (and its key and footprint id to `MIAMI_HEROES` in `shared/world/miami/hero-list.ts` and to `MIAMI_HERO_IDS` in `heroes.ts`, the only part in the first download), then `pnpm --filter @game/miami hero-footprints`: no code change. Its `?at=` place goes in `PLACES` (`shared/world/places.ts`): the same test checks it stands outside the footprint, within 60 m, looking at it.

The schema is `FacadeRecord` in `packages/shared/src/world/miami/deco-facade.ts` (the type is the reference; this page explains it). `checkFacade()` validates a record against its footprint, and `tools/miami/src/facades.test.ts` runs it on every file in the folder.

## Frames and units

- Metres. Each footprint edge `i` (from `outline[i]` to `outline[i + 1]`) is one **face**.
- A face's own frame: `u` runs along the wall from its **left end as seen from outside, facing it** (0 to the edge's length); `y` is up from the ground; `out` is outward from the wall plane (negative is a recess). `faceFrames(outline)` gives each face's left end, directions, length and compass `facing` (0 N, 90 E).
- To find which edge is which: `node tools/miami/deco-shots.mjs --key <hero> --frames` (or `--id <footprint id>`) prints every edge's length, compass facing and which vertex its `u` 0 is. Ocean Drive fronts face about 90 to 100 degrees; the screenshot presets frame the face looking nearest east.
- `site` items and blocks' `outline`s are in **packet-local metres** (x east, z south, from Ocean Drive and 5th Street; world = local + `MIAMI_ORIGIN`, `docs/miami/ARCHITECTURE.md` section 3), never world coordinates, so moving Miami touches no record. `assets/miami/hero-footprints.json` (and the generated `hero-data.ts`) hold the heroes' outlines packet-local too. Every reader places them first with `placeFacade` and `placeFootprint` (`shared/world/miami/deco-facade.ts`): the hero view, `heroPartsOf` (the colliders), the tests. To turn a world point (say, from `?at=` or the debug camera) into a record's: subtract `MIAMI_ORIGIN` (`miamiToLocal`).
- Storeys: storey 0 is the ground floor (`groundM` tall); storey `s` starts at `groundM + (s - 1) * floorToFloorM`. The roof (top of parapet) is `groundM + (floors - 1) * floorToFloorM + parapetM` and must match the footprint's measured `roofM` within 0.5 m (with `volumes`, the tallest roof built, towers aside, must).

## A record by example

```json
{
  "key": "colony",
  "buildingId": "sb-w435587753",
  "frame": "packet-local",
  "gameName": "The Coloni",
  "floors": 3, "groundM": 4.0, "floorToFloorM": 2.9, "parapetM": 1.45,
  "windowPattern": "punched",
  "colours": { "wall": "#f4f2ec", "trim": "#2f6fb5", "glass": "#4d6873", "frame": "#e9e6df", "neon": "#3f8cff", "porch": "#d8cfc0" },
  "groundUse": "cafe",
  "litShare": 0.4,
  "faces": [
    {
      "edge": 1,
      "bays": [
        { "w": 0, "windows": ["shopfront", "pair"] },
        { "w": 5.2, "windows": ["door", "triple"], "colour": "#f4f2ec" },
        { "w": 0, "windows": ["shopfront", "pair"] }
      ],
      "features": [
        { "type": "fin", "u": 19.2, "w": 0.45, "out": 1.4, "y0": 4.4, "y1": 13.5, "colour": "wall", "sign": { "text": "Coloni", "colour": "neon" } },
        { "type": "canopy", "u0": 16.6, "u1": 21.8, "y": 3.1, "out": 2.8, "thick": 0.7, "neon": "neon", "sign": { "text": "Coloni", "colour": "neon" } },
        { "type": "eyebrow", "storeys": [1, 2], "out": 0.5 },
        { "type": "porch", "out": 3.0, "h": 0.45, "cafe": 4 }
      ]
    }
  ],
  "provenance": { "floors": "photo", "colours": "photo", "fin": "estimated" },
  "refs": { "photos": ["https://commons.wikimedia.org/wiki/File:..."] }
}
```

(Illustrative numbers, not the Colony's measured ones.) The full test fixture, which uses every feature and window kind, is `packages/client/src/miami/__fixtures__/deco-sample.json` (on the Cardozo's footprint; it is not a real hotel's look and never ships).

## From the research CSV

| Research column | Record field | Notes |
| --- | --- | --- |
| floors | `floors` | Whole storeys including the ground floor. |
| floor_to_floor_m | `floorToFloorM` | Upper storeys. The ground floor is `groundM` (usually taller: 3.8 to 4.5 m). Fit `groundM` and `parapetM` so the roof matches `roofM` within 0.5 m. |
| podium height / setbacks | `faces[].bays[].top`, `out`, `setback` | A bay with `top` above the roof is a tower bay or frontispiece; `top` below the roof steps the wall above back by `setback` (default 2.5 m). Wings of another height and blocks or towers on the roof: `volumes` (see Stacked massing). |
| window pattern | `windowPattern` and per bay `windows` | `punched`, `ribbon` or `corner-wrap` for faces with no spec; bays name a `WindowKind` per storey (below). |
| glass tint | `colours.glass` | The glazing colour by day. Frames are `colours.frame`. |
| main colours | `colours.wall`, `colours.trim`, `colours.accent`, `colours.accent2` | Plus `neon`, `neon2`, `awning`, `porch`, `base` (a plinth band along the ground). Parts name these or give a `#rrggbb`. |
| signature features | `faces[].features`, `corners`, `site` | Fins, eyebrows, bands, portholes, crowns, signs, canopies, porches, rounded corners, pools. |
| ground-floor use | `groundUse` | `cafe`, `bar`, `restaurant` light the shopfronts fully at night; `lobby` and `shop` a little less. |

## Bays and windows

A face is split left to right into `bays` (`w` metres; `w: 0` shares out what the others leave; widths must add up to the edge length within 0.3 m). A bay may be set out or in (`out`), coloured (`colour`), raised (`top`), and names a window per storey in `windows` (one value for every storey, or a list from the ground up; a short list repeats its last value). Faces with no bays space windows along the wall every `spacing` metres (`windows`, `windowW`, `windowH`). Faces with no spec at all get `defaultFace`, or the record's `windowPattern`.

| WindowKind | Built as |
| --- | --- |
| `none` | Plain wall |
| `single`, `pair`, `triple` | 0.9 / 1.75 / 2.6 m casements with a transom bar, set 17 cm into the wall: reveals, metal frame and mullions, a projecting sill. `windowW`, `windowH` override the size. |
| `wide` | A 2.3 m picture window in three lights |
| `ribbon` | A strip across the whole bay; it runs on unbroken into a neighbouring ribbon bay |
| `corner` | A ribbon that wraps round a rounded corner (`corners`) at the bay's end; on the ground floor, shopfront glass that curves round it |
| `porthole` | A round window with a metal ring and a raised trim ring |
| `glassblock` | A glass-block panel (pale glass with white mortar lines) |
| `door` | A glazed double door with a transom (ground floor) |
| `shopfront` | Ground-floor glazing from the bulkhead to the sign band, mullions every 1.6 m |
| `arch` | An arched opening (an arcade on the ground floor, arched windows above) |

## Features

Positions are in the face's frame (`u`, `y` metres; `out` outward).

| Feature | Fields |
| --- | --- |
| `eyebrow` | A thin ledge over windows: `storeys` (placed just over that storey's window heads) or `y` list; `out`, `thick`, `u0..u1` (default the whole run); `wrap` carries it this far round a sharp corner, or all the way round a rounded one. |
| `band` | Horizontal colour band `y0..y1`, proud by `out`; `lines` adds that many speed lines. |
| `fin` | Vertical blade at `u`, `w` thick, standing `out` from the wall, `y0..y1`; `shape` plain, stepped or round; `sign` puts vertical letters on it, where `signFace` says: up both flanks (`flanks`, default), down its front edge to the street (`front`, as wide as the blade: make it 0.9 m or more), or `both`; `neon` runs tubes up its edge. |
| `pylon` | A frontispiece `u0..u1` up to `y1` (above the roof), proud by `out`, running `depth` back into the building (default 0.9 m); `steps` (`[{ inset, h }]`) stack a stepped top on it, each tier `inset` narrower each side. |
| `sign` | Flat sign centred at `u`, bottom at `y`, `w` by `h`; `mount: 'roof'` stands it on posts on the roof. |
| `canopy` | Entrance slab `u0..u1`, underside at `y`, `out` deep, `thick`; `neon` edge tube; `sign` on its fascia (or standing on it when thinner than 0.5 m). Pools light on the sidewalk at night. |
| `awning` | Canvas awning attached at `y`, `out` deep, dropping `drop`; `stripe` alternates a second colour. |
| `porch` | Raised terrazzo terrace `u0..u1`, `out` deep, `h` high, with `rail`, `steps`, `columns` and `cafe` tables; `umbrellas` stands a café umbrella (colour `umbrella`, default `awning`) over that many of the tables, where the storey above leaves room (not under a canopy or awning: put sidewalk umbrellas in `site` instead). `wrap` (m) carries it round the rounded corner at each end its run reaches (leave `u0`/`u1` out at that end) and that far on along the next face: a wrap-around porch. |
| `porthole`, `glassblock` | Cut into the wall wherever they sit (keep them clear of the windows). A porthole with `lit: false` is a decorative metal disc on the wall instead (in `colour`, default `frame`). |
| `neonLine` | A horizontal neon tube `u0..u1` at `y`. |
| `crown` | Stepped (ziggurat) parapet crown on the roof line, `steps` each `inset` narrower and `h` taller. |
| `rail` | Tubular balcony or terrace rail standing on `y`. |

Sign text is always the parody name (`gameName`), never the real one. `glow` (default 3) is how hard it shines at night; 0 is painted lettering. Lit signs are channel letters: by day their faces show `day` (default a deep shade of `colour`; on a `panel`, a pale tint of it), so a name reads on a pale wall; at night the faces and the neon tube round each letter glow in `colour`, which keeps its hue in the core (the halo carries the spill).

Site items (`site`, packet-local metres; each stands on a `deck` it is inside, otherwise on the ground):

| Item | Fields |
| --- | --- |
| `pool` | `outline`; sunk into a `deck` that contains it, otherwise raised with a low wall. `coping`. |
| `deck` | `outline`, `h` (default 0.3), `colour` (default `porch`). |
| `bar` | Counter at `x, z`, `w` by `d`, turned `yaw`, with a `neon` edge; `front: 'glassblock'` builds its sides of glass block lit from within at night. |
| `wall` | A low wall along `points`, `h` tall, with a coping. |
| `palm` | The game's own palm (the city's street palm model, instanced: one draw per part, two on Low), `h` tall (default 9 m), turned `yaw` (default from its place), in a small planter kerb. |
| `umbrella` | A café or pool umbrella: eight panels `r` across (default 1.3 m) on a pole `h` tall (default 2.4 m), in `colour`, alternating `stripe`; `table: true` sets a café table and two chairs under it along `yaw`. |
| `canopy` | A flat shade roof on posts over `outline` (a bar's), its underside `h` above the ground or deck, `thick` (default 0.22), `colour` (default `awning`). |
| `steps` | A flight of steps down from a deck's edge, along `points` (two points on the edge, in a gap of its walls): treads 0.3 m deep stepping down away from the deck, risers of at most 0.17 m. A deck higher than 0.3 m needs them: the character controller climbs no higher a riser (`h` overrides the height, default the deck's beside it). |

## Colliders

Every hero is solid as it is drawn (`heroColliders` in `shared/world/miami/deco-facade.ts`, from the same `facadeLayout` the kit builds on): the main mass and each wing to its own roof deck, parapets, blocks and towers, the stair bulkhead and AC units, proud and tower bays, pylons, fins, crowns and canopies; porches with their steps, rails and columns (round their wraps); decks, pools (the floor no deeper than 0.27 m under the rim, so a player walks out again: the pools are too shallow to swim), deck steps, bars, site walls, palms and shade canopies with their posts. Eyebrows, awnings, wall signs, neon, sills and furniture have none (overhead, out of reach or too thin). Decks and low site walls are seated against the building (`seatFacade`): a deck edge along the building that stops up to 1.5 m short of its wall, and a wall end that stops short of it, run 0.5 m into the wall, drawn and solid alike. A traced deck that stops a hand's width short leaves a slot too narrow to stand in, and a player jumping into it was squeezed through the wall into the building's hollow inside (the Brooklyner's deck against its west wing, from 10th Street); `hero-colliders.test.ts` replays that jump and hops round both ends of the deck. A record change changes its collider with no code: re-run `pnpm --filter @game/miami hero-footprints`, which also writes the records the server and the prediction world read (`shared/world/miami/hero-data.ts`). Colliders are hollow shells, and a jump comes down at its take-off height whatever is under it (`jump.ts`), so a jump that ended over the 0.45 m pool deck left the player inside the deck, and from there through the wing: the real cause of the headless player. So every solid that stands on the ground and is no taller than 1.5 m (`HERO_FLOOR_MAX`: decks, pools, low walls, steps, bars) is also a **raised floor** (`heroFloors` in `hero-solids.ts`, carried on its mesh as `floors`): `PhysicsWorld.floorAt` stands anyone inside one on its top, and a landing comes down on it. The blockout's flat prism is left out for every `MIAMI_HEROES` id (`partsOf` in `blockout-physics.ts`); each hero's solids are cut into collider parts of about 200 triangles like the blockout's (`heroPartsOf`), keyed `heroPartKey(id, n)`, that load and free with their 256 m tile (F4).

## Stacked massing (`volumes`)

One footprint, several heights. `volumes` (optional) lists parts whose roof differs from the record's main one; storeys keep the record's `groundM` and `floorToFloorM`, and a volume's roof is `groundM + (floors - 1) * floorToFloorM + parapetM` (its `parapetM` defaults to the record's).

- **Wing** `{ "from": 1, "to": 8, "floors": 4 }`: the outline from vertex `from` round to vertex `to`, closed by the straight chord from `to` back to `from` (it must run inside the footprint). Its faces (edges `from` .. `to - 1`) build to the wing's storeys and roof, so their features should stop at its top storey; the rest keeps the record's. Where the two roofs differ the taller side's wall stands on the chord over the lower roof, with windows on the storeys that clear it. Lower or taller than the main. Wings may not share edges, and a rounded corner may not sit on a wing's end vertex.
- **Block** `{ "outline": [[x, z], ...], "floors": 6 }` (packet-local metres like `site`, inside the footprint): stands on the roof under it (a wing's if its centre is in one, else the main) and rises to its own roof with walls and windows on every side: a rooftop addition, a stair or lift tower, a stepped tower (overlap neighbouring blocks by 0.2 m so their parapets hide inside each other). Keep it a little inside the outline (0.3 m clears the parapet).
- **Tower** (a block with `"tower": true`): like fins and pylons it may rise past the measured roof, so the roof check leaves it out. All towers together may cover at most a tenth of the footprint: the LiDAR roof is the P90 of the roof points, so anything bigger would have set it.
- `windows` (one kind, default `single`) and `spacing` (default 3.1 m) dress a volume's own walls; `colour` its stucco; `rooftop` its furniture (a wing defaults to the record's, a block to one AC unit). Roof furniture keeps off blocks.

`checkFacade` checks the tallest roof built (main or volume, towers aside) against the footprint's `roofM`, so a record can't hide a wrong main roof under a taller volume, or rise past the LiDAR outside a slim tower. The Brooklyner (`clevelander.json`) uses all three: a four-storey west wing, a six-storey block at the measured 20.7 m roof, and a stepped tower to 24.8 m.

Extensions added by the kit (all optional): `Bay.windowH`, `Bay.setback`, `FaceSpec.windowW`, `FaceSpec.windowH`, `fin.neon`, `rooftop { units, bulkhead, colour }` (default three AC units and a stair bulkhead, placed from the building id). Review 2 added `fin.signFace`, `pylon.depth`, `pylon.steps`, `porch.umbrellas`, `porch.umbrella`, `porch.wrap`, `porthole.lit`, `SignSpec.day`, `bar.front` and the site items `palm`, `umbrella` and `canopy`, and ground-floor `corner` glazing. F5 (#1573) added the site item `steps`.

## Day look

The heroes' stucco is their own material over the city kit's stucco maps (shared): the grain boosted and a coarse second sample of the map mottling the paint over about 12 m, so the walls read as rendered stucco at street distance. The fronts face east, in shade from noon, where the sky's blue image light alone turned cream walls blue-grey and the tone mapping washed them out: a hero wall takes half the sky's image light (`aoNode`: it sees half the sky) and gets the other half back as a warm bounce off the street (emissive by day, about a tenth of its colour; never a light). The kit bakes shading into the vertex colour: grime at the foot of the walls, the wall darker under eyebrows, canopies, awnings and deep bands (fading over about 1.5 times their depth), undersides and window reveals darker, and every face a slightly different tint (blended round rounded corners). Decks and terrazzo get the same treatment on the kit's tile maps. Colours in a record are the paint as it is: the lighting makes them read warm.

## Night

Rooms are held at 14:00 unless the server runs with `DAYNIGHT=1`; `?time=22` shows night locally. A share of the windows (`litShare`, default 0.35) light up with warm or cool rooms and drawn curtains (the city kit's glass shader), the ground floor glows by `groundUse` as a café seen through the glass (a warm bulb held to 0.6, a lit ceiling over a darker floor, pools under pendant lamps every 2.4 m, the dark band of tables and people low down), canopies and porches throw light pools on the pavement, and neon glows through additive halo cards in its own colour (full strength on Low, which has no bloom; weaker on Medium and High, where bloom adds to them). Glass-block bars glow from within. The stucco is floodlit, as Ocean Drive's fronts are: an emissive uplight wash strongest at the foot of the walls and fading up them (undersides catch more), in a warm white tinted a little by the hotel's accent (`washOf` in the kit). Neon and the wash are emissive only, never lights.

Signs share one 1024 px atlas (fins' tall signs lie on their side in it). If they ever outgrow it, all signs shrink together (to 30% at most), and past that the sign that still doesn't fit is left out and named in the view's `problems` (`window.__game.miami.heroProblems`); the other heroes keep theirs. The shipped records' signs must fit at full size (`deco-kit.test.ts`).

## Previewing and screenshots

With the game running locally (`pnpm assets` once, then `pnpm dev`):

```
node tools/miami/deco-shots.mjs --key breakwater                      # every view, Low and Medium, 14:00 and 22:00
node tools/miami/deco-shots.mjs --key breakwater --view front --quality low --time 22
node tools/miami/deco-shots.mjs --record /tmp/breakwater-draft.json   # a draft not in assets/miami/facades yet
node tools/miami/deco-shots.mjs --key colony --camera 60,8,-290,30,6,-310 --name porch   # x, z packet-local
```

Views: `front`, `corner-left`, `corner-right`, `aerial`, `street`, framed on the hero's front face (the one looking nearest east). Shots go to `/mnt/project-files/miami-island/mi5/<key>/` as `<key>-<view>-<quality>-<time>.png`, with draw calls and triangles printed for each. One page load per quality and time takes about 25 s on Low and 45 s on Medium on the cloud box (4 CPUs, software GL), each view about 4 s more; the full set (5 views, Low and Medium, day and night) about 6 minutes. A record edited in `assets/miami/facades` hot-reloads in a running dev page; `--record` injects one through `window.__decoRecords` (dev builds only).

In the browser: `http://localhost:5173/?at=<x>,<z>,<yaw>&quality=low&time=22`.

## Limits (what the kit doesn't do yet)

- Stacked massing is by `volumes` (wings bounded by outline vertices and a chord, blocks on a roof). A setback that doesn't fall on outline vertices still needs a bay `top` below the roof, whose terrace sits under the roof's edge (reads as a loggia). Face features (signs, neon lines) can reach a block's walls by `out` (negative, measured from the face's plane); bands and eyebrows can't.
- Rounded corners only on convex corners; the tangent length is capped at half of each edge.
- Eyebrows that wrap a sharp corner onto a face that has its own eyebrow at the same height will overlap: give the wrap to one face only.
- Heroes are not destructible and have no colliders yet: they get them when the MI3 blockout (branch `miami-blockout`) lands, which keeps a solid collider for every footprint, heroes included.
- Café tables are simple stand-ins (a disc and two chairs); real café furniture can replace them. Umbrellas are simple eight-panel cones.
- The baked shading is per vertex: it follows ledges and canopies along a face, not round fins or onto neighbouring buildings (no real contact shadows).
- A porch wrap and an eyebrow wrap don't check what is already on the next face: give a wrap to one face only.
