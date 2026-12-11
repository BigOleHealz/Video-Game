# Hero facade records (MI5)

Real Miami's landmark hotels are hand-written **facade records**: one JSON file per hero in `assets/miami/facades/<key>.json`. The Deco kit (`packages/client/src/miami/deco-kit.ts`) builds each record on the hero's real footprint (`assets/miami/buildings.json`, read by `buildingId`; outlines are never copied or scaled), and `deco-heroes-view.ts` merges every hero into one mesh per material inside MiamiView's lazy chunk. Adding a hero is adding its JSON (and its key and footprint id to `MIAMI_HEROES` in `shared/world/miami/heroes.ts`): no code change.

The schema is `FacadeRecord` in `packages/shared/src/world/miami/deco-facade.ts` (the type is the reference; this page explains it). `checkFacade()` validates a record against its footprint, and `tools/miami/src/facades.test.ts` runs it on every file in the folder.

## Frames and units

- Metres. Each footprint edge `i` (from `outline[i]` to `outline[i + 1]`) is one **face**.
- A face's own frame: `u` runs along the wall from its **left end as seen from outside, facing it** (0 to the edge's length); `y` is up from the ground; `out` is outward from the wall plane (negative is a recess). `faceFrames(outline)` gives each face's left end, directions, length and compass `facing` (0 N, 90 E).
- To find which edge is which: `node tools/miami/deco-shots.mjs --key <hero> --frames` (or `--id <footprint id>`) prints every edge's length, compass facing and which vertex its `u` 0 is. Ocean Drive fronts face about 90 to 100 degrees; the screenshot presets frame the face looking nearest east.
- `site` items are in world metres (x east, z south).
- Storeys: storey 0 is the ground floor (`groundM` tall); storey `s` starts at `groundM + (s - 1) * floorToFloorM`. The roof (top of parapet) is `groundM + (floors - 1) * floorToFloorM + parapetM` and must match the footprint's measured `roofM` within 0.5 m (with `volumes`, the tallest roof built, towers aside, must).

## A record by example

```json
{
  "key": "colony",
  "buildingId": "sb-w435587753",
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
| `corner` | A ribbon that wraps round a rounded corner (`corners`) at the bay's end |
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
| `fin` | Vertical blade at `u`, `w` thick, standing `out` from the wall, `y0..y1`; `shape` plain, stepped or round; `sign` puts vertical letters up both flanks; `neon` runs tubes up its edge. |
| `pylon` | A frontispiece `u0..u1` up to `y1` (above the roof), proud by `out`. |
| `sign` | Flat sign centred at `u`, bottom at `y`, `w` by `h`; `mount: 'roof'` stands it on posts on the roof. |
| `canopy` | Entrance slab `u0..u1`, underside at `y`, `out` deep, `thick`; `neon` edge tube; `sign` on its fascia (or standing on it when thinner than 0.5 m). Pools light on the sidewalk at night. |
| `awning` | Canvas awning attached at `y`, `out` deep, dropping `drop`; `stripe` alternates a second colour. |
| `porch` | Raised terrazzo terrace `u0..u1`, `out` deep, `h` high, with `rail`, `steps`, `columns` and `cafe` tables. |
| `porthole`, `glassblock` | Cut into the wall wherever they sit (keep them clear of the windows). |
| `neonLine` | A horizontal neon tube `u0..u1` at `y`. |
| `crown` | Stepped (ziggurat) parapet crown on the roof line, `steps` each `inset` narrower and `h` taller. |
| `rail` | Tubular balcony or terrace rail standing on `y`. |

Sign text is always the parody name (`gameName`), never the real one. `glow` (default 3) is how hard it shines at night; 0 is painted lettering.

Site items (`site`, world metres): `pool` (outline; sunk into a `deck` that contains it, otherwise raised with a low wall), `deck`, `bar` (with a `neon` edge), `wall`.

## Stacked massing (`volumes`)

One footprint, several heights. `volumes` (optional) lists parts whose roof differs from the record's main one; storeys keep the record's `groundM` and `floorToFloorM`, and a volume's roof is `groundM + (floors - 1) * floorToFloorM + parapetM` (its `parapetM` defaults to the record's).

- **Wing** `{ "from": 1, "to": 8, "floors": 4 }`: the outline from vertex `from` round to vertex `to`, closed by the straight chord from `to` back to `from` (it must run inside the footprint). Its faces (edges `from` .. `to - 1`) build to the wing's storeys and roof, so their features should stop at its top storey; the rest keeps the record's. Where the two roofs differ the taller side's wall stands on the chord over the lower roof, with windows on the storeys that clear it. Lower or taller than the main. Wings may not share edges, and a rounded corner may not sit on a wing's end vertex.
- **Block** `{ "outline": [[x, z], ...], "floors": 6 }` (world metres, inside the footprint): stands on the roof under it (a wing's if its centre is in one, else the main) and rises to its own roof with walls and windows on every side: a rooftop addition, a stair or lift tower, a stepped tower (overlap neighbouring blocks by 0.2 m so their parapets hide inside each other). Keep it a little inside the outline (0.3 m clears the parapet).
- **Tower** (a block with `"tower": true`): like fins and pylons it may rise past the measured roof, so the roof check leaves it out. All towers together may cover at most a tenth of the footprint: the LiDAR roof is the P90 of the roof points, so anything bigger would have set it.
- `windows` (one kind, default `single`) and `spacing` (default 3.1 m) dress a volume's own walls; `colour` its stucco; `rooftop` its furniture (a wing defaults to the record's, a block to one AC unit). Roof furniture keeps off blocks.

`checkFacade` checks the tallest roof built (main or volume, towers aside) against the footprint's `roofM`, so a record can't hide a wrong main roof under a taller volume, or rise past the LiDAR outside a slim tower. The Brooklyner (`clevelander.json`) uses all three: a four-storey west wing, a six-storey block at the measured 20.7 m roof, and a stepped tower to 24.8 m.

Extensions added by the kit (all optional): `Bay.windowH`, `Bay.setback`, `FaceSpec.windowW`, `FaceSpec.windowH`, `fin.neon`, `rooftop { units, bulkhead, colour }` (default three AC units and a stair bulkhead, placed from the building id).

## Night

Rooms are held at 14:00 unless the server runs with `DAYNIGHT=1`; `?time=22` shows night locally. A share of the windows (`litShare`, default 0.35) light up with warm or cool rooms and drawn curtains (the city kit's glass shader), the ground floor glows by `groundUse`, canopies and porches throw light pools on the pavement, and neon glows through bloom on Medium and High and through additive halo cards on Low. Neon is emissive only, never a light.

## Previewing and screenshots

With the game running locally (`pnpm assets` once, then `pnpm dev`):

```
node tools/miami/deco-shots.mjs --key breakwater                      # every view, Low and Medium, 14:00 and 22:00
node tools/miami/deco-shots.mjs --key breakwater --view front --quality low --time 22
node tools/miami/deco-shots.mjs --record /tmp/breakwater-draft.json   # a draft not in assets/miami/facades yet
node tools/miami/deco-shots.mjs --key colony --camera 4560,8,3810,4530,6,3790 --name porch
```

Views: `front`, `corner-left`, `corner-right`, `aerial`, `street`, framed on the hero's front face (the one looking nearest east). Shots go to `/mnt/project-files/miami-island/mi5/<key>/` as `<key>-<view>-<quality>-<time>.png`, with draw calls and triangles printed for each. One page load per quality and time takes about 25 s on Low and 45 s on Medium on the cloud box (4 CPUs, software GL), each view about 4 s more; the full set (5 views, Low and Medium, day and night) about 6 minutes. A record edited in `assets/miami/facades` hot-reloads in a running dev page; `--record` injects one through `window.__decoRecords` (dev builds only).

In the browser: `http://localhost:5173/?at=<x>,<z>,<yaw>&quality=low&time=22`.

## Limits (what the kit doesn't do yet)

- Stacked massing is by `volumes` (wings bounded by outline vertices and a chord, blocks on a roof). A setback that doesn't fall on outline vertices still needs a bay `top` below the roof, whose terrace sits under the roof's edge (reads as a loggia). Face features (signs, neon lines) can reach a block's walls by `out` (negative, measured from the face's plane); bands and eyebrows can't.
- Rounded corners only on convex corners; the tangent length is capped at half of each edge.
- Eyebrows that wrap a sharp corner onto a face that has its own eyebrow at the same height will overlap: give the wrap to one face only.
- Heroes are not destructible and have no colliders of their own yet (the MI3 blockout keeps their footprint colliders).
- Café tables are simple stand-ins (a disc and two chairs); real café furniture can replace them.
