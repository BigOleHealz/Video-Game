# Fish species

Spearfishing today (`shared/src/spearfish.ts`, `server/src/spearfish.ts`), and the species data a boat fishing
mini-game will reuse. Nothing here builds the fishing game.

## The species table

`FISH` in `shared/src/spearfish.ts` has one row per `FishKind` (the wire sends the index, so only ever append):

| Field | Meaning |
|---|---|
| `id`, `name`, `model` | Stable kebab-case id (saves, the fishing game), display name, manifest id of the body |
| `length`, `height`, `width` | Body drawn and speared, metres. Height and width are the model's own proportions, fins included |
| `habitat`, `depth` | `reef` or `pelagic`, and the water depth (m below the surface) it is found at |
| `rarity`, `sizeCm` | `common`, `uncommon` or `rare`; smallest to biggest fish. A school's fish are 0.84..1.08 of `length`, so the top of `sizeCm` is a record fish only a fishing rod or a lucky roll finds |
| `weight` | `[a, b]`: kilograms are `a * lengthCm ** b` (`fishWeightKg`) |
| `pricePerKg` | What the fish market pays per kilogram, times `FISH_PRICE_RATE` (`shared/fish-market.ts`). Spearfishing itself pays points (`value` per centimetre), not cash |
| `pace` | How fast its school loops, radians a second |

| Species | Body | Where | Rarity |
|---|---|---|---|
| Coral fish, Atlantic spadefish, great barracuda | 0.5 to 1.2 m | East Quay reef | common to uncommon |
| Grouper (3 schools), snapper (3) | 0.8 m, 0.45 m | Patch reefs and the wreck, 3 to 5 m down | uncommon, common |
| Giant trevally, greater amberjack | 0.9 m, 1.0 m | Reef edges and the shelf's rim, 3 to 6 m down | uncommon |
| Spanish mackerel | 0.8 m | Along the rim of the shelf, 3 m down | common |
| Yellowfin tuna | 1.25 m | Open sea past the drop-off, 7 to 9 m down, packs of 4 to 5 | uncommon |
| Bluefin tuna | 1.6 m | Deep water, 11 to 12 m down, 2 to 3 | rare |
| Marlin | 3 m, bill included | Deep water, 6 to 7 m down, one or two on wide loops | rare |

Schools are `SCHOOLS`, appended after the originals so older fish keep their keys. A school is a loop: a fish's pose
is a pure function of the tick, so the server's hit test and every client's drawing agree and nothing about a fish
is streamed. The wire carries which fish are speared, each school's startle and each diver's tally.
`shared/src/spearfish.test.ts` walks every fish for five minutes to prove it stays in open water, clear of the seabed,
and checks that pelagics sit past the plateau's rim and reef fish inside the bay.

Limits to remember: fish keys and the school count are one byte on the wire (`FISH_TOTAL <= 255`, a test guards it),
and a catch's length and a diver's best are 16 bits (a marlin is over 255 cm).

## Models

Eight bodies live in `assets/models/fish/`, credited in `CREDITS.md`. Seven are CC0 photogrammetry scans from
ffish.asia (market fish, a million triangles each); the marlin is CC BY. To add a species from a scan:

1. Download the GLB from Sketchfab (`SKETCHFAB_API_TOKEN`; never print or commit it).
2. `python3 -I tools/rig/decimate.py in.glb out.glb 6000` (Blender's collapse decimator, `pip install bpy`). The
   scans are cut into 65k-vertex chunks, so the script joins them first or the decimator stalls at borders.
3. `tsx tools/assets/src/make-fish.ts out.glb fish.glb --tile 512`: packs the UDIM tiles into one atlas, drops the
   colour-chart card the scans carry, and joins to one mesh with one material.
4. `tsx tools/assets/src/import-model.ts fish.glb assets/models/fish/<id>.glb --tris 12000 --tex 1024 --length 1`
   (add `--ry 90` or similar until the nose points to -X), then `pnpm assets`, credits, and commit `assets/ktx2-cache`.

Each body is about 6,000 triangles and 0.3 MB built (LOD1 is 4,000). The client loads a species only when the camera
comes within range of one of its schools (`client/src/reef-fish.ts`), so none of it counts towards the first download.

## Drawing

One instanced draw per species. The vertex shader swims each fish: a side-to-side wave grows from the head to the
tail, faster for a startled fish and slower for a marlin. The instance's own matrix is applied after the bend in the
shader (see `client/src/sea-life/manatee.ts` for why). `__game.fishOfKind(kind)` returns where every fish of a species is,
and `__game.reef.loaded` lists the species built, for screenshots and tests.

## Gaps

- No realistic mahi-mahi exists under a free licence (the two on Sketchfab are flat cartoons). Add one when a scan appears.
- The Hong Kong grouper and blacktail snapper are Indo-Pacific species standing in for their Caribbean kin; the
  giant trevally stands in for the crevalle jack.
- Scans are rigid meshes; swimming is the shader's bend, with no fins flapping.

## The fish market

A speared fish goes into the diver's catch bag (60 kg or 8 fish; `server/fish-market.ts`) instead of paying cash. The
fishmonger's stall on the East Quay jetty head's north edge buys the bag by weight (`fishValue`: kilograms times
`pricePerKg` times `FISH_PRICE_RATE`, half again for a trophy, double for the reef's bounty species, and a per-player demand
that drops 8% for each fish of one species sold and recovers in three minutes). Marlin and bluefin are heavier than the
bag: they are hauled alone, at half pace, with no sprint and no diving. The bag is session-only (lost on death or leaving).
Local testing: spear for real, or drive `__game.fishMarket` and `__game.sellFish(0 | 1)`.
