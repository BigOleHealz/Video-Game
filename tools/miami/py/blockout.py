"""MI3: Miami's blockout as compact game data (docs/MIAMI-ISLAND.md sections 8 and 10).

Reads the shipped buildings, streets and land use (assets/miami/*.json) and the game's Miami lands
(packages/shared/src/world/miami/coast-data.ts, written by coast.py) and writes
packages/shared/src/world/miami/blockout-data.ts: every building as solid massing (prisms), the street centrelines
with their widths, and the grass and sand polygons, clipped to the lands they stand on, quantised to 0.1 m and
varint-encoded as base64 strings. Deterministic: the same inputs give the same file, byte for byte.

    cd tools/miami/py && python3 blockout.py        # writes blockout-data.ts, prints counts and what it dropped
    python3 blockout.py --check                      # fails if blockout-data.ts or tiles/index.json is stale

What goes in (docs/miami/approximations.md, "Phase notes", lists what this approximates):
- Buildings of the districts south-beach, south-pointe, brickell and downtown, and `outer` ones on the mainland or
  Miami Beach (place 'mainland', 'miami-beach' or none). The bay's islands (Venetians, Palm, Hibiscus, Star, Fisher,
  Dodge, Virginia Key, Watson) stay bare until their research arrives. A building whose centroid is not on one of
  the built lands (LANDS below) is dropped and listed. A landmark whose appearance is 'omit' or 'cleared-lot' is dropped.
- Each building is one prism (its outline and holes, from the ground to roofM); one with OSM building parts is the
  base outline up to min(roofM, the lowest part's roof) and each part from max(its minHeightM, that) to its roof.
- A landmark with a LiDAR roof window (measuredRoofM, the packet's 6x6 m sample of the main roof) builds the prism it
  names to it: its part (partId), else the building's tallest prism (unless the window is below that prism's foot; a row
  that only copies the footprint's own roof, as the #1333 South Beach additions do, is no window). The footprint P90 can catch a crown or rooftop
  plant (Brickell City Centre EAST +5 m, Jade +6 m) or miss a small top roof (Four Seasons -4.8 m); the spec's spot
  checks hold the built roof to the window within 0.5 m (docs/MIAMI-ISLAND.md section 6).
- Streets: every item on the built lands, cut where it is a bridge or a tunnel (bridgeAt, tunnelAt; whole items
  flagged bridge, tunnel or off level 0 without ranges), and clipped to the lands, so nothing runs over the water
  (causeways, piers, boardwalks): MI4 builds the crossings. Roads are asphalt; footways, paths, cycleways, steps,
  pedestrian streets and tracks are paving.
- Land use: parks, grass, gardens, pitches, playgrounds, recreation grounds, heath, scrub, woods, the cemetery and
  greenfield lots as grass, clipped to the lands less the
  beach's sand land (so Lummus Park's polygon gives its lawn, not the beach); beach and sand polygons as sand.

Encoding (decoded by shared world/miami/blockout.ts): each stream is unsigned LEB128 varints, signed values zigzagged,
coordinates in decimetres as steps from the previous coordinate written to the same stream.
- buildings: count, then per building: prisms, then per prism: bottom dm, top dm, rings, then per ring: vertices, steps.
- streets: count, then per line: kind (0 asphalt, 1 paving), width dm, points, steps.
- landuse: count, then per polygon: kind (0 grass, 1 sand), rings, then per ring: vertices, steps.
- ids: the buildings' ids, comma-separated, in order.
- cells (F1, #1569, grid.py): the buildings come a 256 m tile at a time (their owner cell's tile, from buildings.json's
  `cell`); count of tiles, then per tile: its column and row as steps from the previous tile's, its district (index
  into `districts`), its buildings' count, then each building's cell in the tile as (cz & 3) * 4 + (cx & 3).
- districts: `id:slot:chunk`, comma-separated, in slot order (grid.DISTRICTS).

Also writes assets/miami/tiles/index.json (tile_index): the districts as tile sets, and per tile its box, building count
and collider triangles. `--check` writes nothing and fails if either output would change (a byte-for-byte rerun).
"""
from __future__ import annotations

import base64
import math
import re
import sys
from pathlib import Path

import shapely
from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.ops import substring, unary_union

import frame
import grid

ROOT = Path(__file__).resolve().parents[3]
BUILDINGS = ROOT / "assets" / "miami" / "buildings.json"
STREETS = ROOT / "assets" / "miami" / "streets.json"
LANDUSE = ROOT / "assets" / "miami" / "landuse.json"
LANDMARKS = ROOT / "assets" / "miami" / "landmarks.json"
COAST = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "coast-data.ts"
OUT = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "blockout-data.ts"
TILE_INDEX = ROOT / "assets" / "miami" / "tiles" / "index.json"

QUANT = 0.1
DISTRICTS = {"south-beach", "south-pointe", "brickell", "downtown"}
OUTER_PLACES = {"mainland", "miami-beach", None}
BLOCKED = {"venetian-islands", "palm-island", "hibiscus-island", "star-island", "fisher-island", "dodge-island", "virginia-key", "watson-island"}
# The lands the blockout builds on: the mainland's three pieces, Miami Beach's town, beach and north end, Brickell Key.
LANDS = ["Miami Beach", "Miami Beach sand", "Miami Beach north of Collins Canal", "Downtown Miami", "Spring Garden", "Brickell", "Brickell Key"]
SAND_LANDS = {"Miami Beach sand"}
PAVING = {"footway", "cycleway", "path", "steps", "pedestrian", "track"}
# Lawns and parks, and the natural cover the blockout has no material of its own for yet (heath, scrub, woods, the
# cemetery, greenfield lots): grass until later phases plant them.
GRASS = {"grass", "park", "garden", "pitch", "dog_park", "playground", "recreation_ground", "village_green", "meadow", "heath", "scrub", "wood", "forest", "grave_yard", "greenfield"}
SAND = {"beach", "sand"}
# Pieces shorter than this (m) or smaller than this (m2) are dropped.
MIN_LINE = 1.0
MIN_AREA = 4.0


def lands():
    """The game's Miami lands (name -> polygon), decoded from coast-data.ts as lands.ts does."""
    text = COAST.read_text()
    out = {}
    for name, kind, d in re.findall(r'\{ name: "([^"]+)", kind: \'(\w+)\', source: "[^"]*", d: \'([-0-9,]+)\' \}', text):
        v = [int(s) for s in d.split(",")]
        x, z = v[0], v[1]
        ring = [(x / 10, z / 10)]
        for k in range(2, len(v) - 1, 2):
            x += v[k]
            z += v[k + 1]
            ring.append((x / 10, z / 10))
        out[name] = (kind, Polygon(ring))
    return out


class Stream:
    def __init__(self):
        self.buf = bytearray()
        self.x = 0
        self.z = 0

    def uint(self, v):
        assert v >= 0, v
        while True:
            b = v & 0x7F
            v >>= 7
            if v:
                self.buf.append(b | 0x80)
            else:
                self.buf.append(b)
                return

    def sint(self, v):
        self.uint((v << 1) if v >= 0 else ((-v << 1) - 1))

    def points(self, q):
        self.uint(len(q))
        for x, z in q:
            self.sint(x - self.x)
            self.sint(z - self.z)
            self.x, self.z = x, z

    def b64(self):
        return base64.b64encode(bytes(self.buf)).decode("ascii")


def qring(coords, closed=True):
    """Coordinates to decimetres, repeats (and the closing point) dropped."""
    q = []
    for x, z in coords:
        p = (round(x / QUANT), round(z / QUANT))
        if not q or q[-1] != p:
            q.append(p)
    while closed and len(q) > 1 and q[0] == q[-1]:
        q.pop()
    return q


def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for p in getattr(g, "geoms", []) for p in polys(p)]


def lines(g):
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    return [p for p in getattr(g, "geoms", []) for p in lines(p)]


def valid(points):
    p = Polygon(points)
    return p if p.is_valid else shapely.make_valid(p)


def main(check: bool = False) -> int:
    land = lands()
    built = unary_union([land[n][1] for n in LANDS])
    lawn_ground = unary_union([land[n][1] for n in LANDS if n not in SAND_LANDS])
    prepared_built = shapely.prepared.prep(built)

    data = frame.load_placed(BUILDINGS)
    marks = frame.load_placed(LANDMARKS)["items"]
    appear = {it["key"]: it.get("appearance") for it in marks}
    # Roof windows: building id -> [(part id or None for the tallest prism, roof m)].
    windows = {}
    for it in marks:
        if it.get("measuredRoofM") is not None and it.get("buildingId"):
            windows.setdefault(it["buildingId"], []).append((it.get("partId"), float(it["measuredRoofM"])))
    parts_of = {}
    for p in data["parts"]:
        parts_of.setdefault(p["buildingId"], []).append(p)

    picked, dropped, skipped = [], [], {"district": 0, "landmark": 0, "trace": 0}
    for b in data["items"]:
        # #1337's LiDAR traces are low-confidence shapes: the island build tickets place them, not the MI3 blockout.
        if b.get("footprintSource") == "lidar-trace":
            skipped["trace"] += 1
            continue
        place = b.get("place")
        ok = b["district"] in DISTRICTS or (b["district"] == "outer" and place in OUTER_PLACES)
        if not ok or place in BLOCKED:
            skipped["district"] += 1
            continue
        if b.get("landmark") and appear.get(b["landmark"]) in ("omit", "cleared-lot"):
            skipped["landmark"] += 1
            continue
        c = valid(b["outline"]).centroid
        if not prepared_built.contains(c):
            dropped.append((b["id"], round(c.x, 1), round(c.y, 1), b.get("place") or b["district"]))
            continue
        picked.append((c, b))
    # In tile order (F1, #1569: the tile of the building's shipped owner cell), so each tile's buildings are a run.
    tile_of = {b["id"]: grid.tile_of_cell(*b["cell"]) for _, b in picked}
    picked.sort(key=lambda cb: (tile_of[cb[1]["id"]][1], tile_of[cb[1]["id"]][0], cb[1]["id"]))

    bs = Stream()
    bs.uint(len(picked))
    ids = []
    prisms = 0
    vertices = 0
    roofed = 0
    # Per tile (F1): its buildings, the box round their prisms (x0, z0, x1, z1, top) and the collider triangles they make
    # (blockout-physics.ts prismTriangles: two a wall edge, and a roof, plus an underside off the ground, of about a
    # triangle a vertex).
    tiles = {}
    for _, b in picked:
        ids.append(b["id"])
        tile = tiles.setdefault(tile_of[b["id"]], {"buildings": [], "box": [math.inf, math.inf, -math.inf, -math.inf, 0.0], "tris": 0})
        tile["buildings"].append(b)
        box = tile["box"]
        rings = [b["outline"], *(b.get("holes") or [])]
        out = []
        roof = b["roofM"]
        ps = parts_of.get(b["id"], [])
        base = min([roof, *(p["roofM"] for p in ps)])
        out.append((0, base, rings))
        named = {}
        for p in sorted(ps, key=lambda p: p["id"]):
            lo = max(p.get("minHeightM") or 0.0, base)
            if p["roofM"] - lo >= 0.3:
                named[p["id"]] = len(out)
                out.append((lo, p["roofM"], [p["outline"], *(p.get("holes") or [])]))
        for part, window in windows.get(b["id"], []):
            if not part and ps and abs(window - roof) < 0.005:
                # The row copies the footprint's own P90 roof (the South Beach additions, #1333): no window, so the
                # measured parts stand (the Fillmore's fly tower part is 26.29 m over a 24.74 m footprint P90).
                continue
            k = named.get(part) if part else max(range(len(out)), key=lambda i: out[i][1])
            if k is None:
                continue
            lo, _, rs = out[k]
            if window - lo < 0.3:
                # The sample is a lower roof than this prism stands on (a civic row naming no part, e.g. the
                # Alfred I. duPont Building's 75.5 m main roof under its 80.6 m tower part): leave the prism.
                continue
            out[k] = (lo, window, rs)
            roofed += 1
        bs.uint(len(out))
        for lo, hi, rs in out:
            qs = [q for q in (qring(r) for r in rs) if len(q) >= 3]
            qlo, qhi = round(lo / QUANT), max(round(hi / QUANT), round(lo / QUANT) + 1)
            edges = sum(len(q) for q in qs)
            tile["tris"] += edges * 2 + edges * (2 if qlo > 0 else 1)
            for q in qs:
                for qx, qz in q:
                    box[0], box[1], box[2], box[3] = min(box[0], qx), min(box[1], qz), max(box[2], qx), max(box[3], qz)
            box[4] = max(box[4], qhi)
            bs.uint(qlo)
            bs.uint(qhi)
            bs.uint(len(qs))
            for q in qs:
                bs.points(q)
                vertices += len(q)
            prisms += 1

    # Streets.
    items = frame.load_placed(STREETS)["items"]
    ss = Stream()
    kept = []
    cut = {"bridge": 0, "tunnel": 0, "level": 0, "water": 0}
    for it in items:
        if it.get("bridge") and not it.get("bridgeAt"):
            cut["bridge"] += 1
            continue
        if it.get("tunnel") and not it.get("tunnelAt"):
            cut["tunnel"] += 1
            continue
        if it.get("level") not in (None, 0):
            cut["level"] += 1
            continue
        line = LineString(it["points"])
        if line.length < MIN_LINE:
            continue
        # The fractions along the line that are on the ground (not a bridge's or a tunnel's).
        gone = sorted([*(it.get("bridgeAt") or []), *(it.get("tunnelAt") or [])])
        keep, t = [], 0.0
        for a, b in gone:
            if a > t:
                keep.append((t, a))
            t = max(t, b)
        if t < 1:
            keep.append((t, 1.0))
        if gone:
            cut["bridge" if it.get("bridgeAt") else "tunnel"] += 1
        pieces = [substring(line, a, b, normalized=True) for a, b in keep if b - a > 1e-6]
        kind = 1 if it["class"] in PAVING else 0
        width = round(it["widthM"] / QUANT)
        for piece in pieces:
            if piece.geom_type != "LineString" or piece.length < MIN_LINE:
                continue
            on = lines(piece.intersection(built))
            if sum(l.length for l in on) < piece.length - 0.5:
                cut["water"] += 1
            for l in on:
                q = qring(l.coords, closed=False)
                if len(q) >= 2 and l.length >= MIN_LINE:
                    kept.append((kind, width, q))
    # Asphalt first, then paving; each in a stable order (by first point).
    kept.sort(key=lambda k: (k[0], k[2][0][1] // 2560, k[2][0][0] // 2560, k[2]))
    ss.uint(len(kept))
    for kind, width, q in kept:
        ss.uint(kind)
        ss.uint(width)
        ss.points(q)

    # Land use.
    uses = frame.load_placed(LANDUSE)["items"]
    ls = Stream()
    shapes = []
    for it in uses:
        cls = it.get("class")
        if "outline" not in it or (cls not in GRASS and cls not in SAND):
            continue
        p = valid(it["outline"]) if not it.get("holes") else shapely.make_valid(Polygon(it["outline"], it["holes"]))
        on = p.intersection(lawn_ground if cls in GRASS else built)
        for piece in polys(on):
            if piece.area < MIN_AREA:
                continue
            piece = shapely.set_precision(piece, QUANT)
            for pp in polys(piece):
                rings = [qring(pp.exterior.coords), *(qring(r.coords) for r in pp.interiors)]
                rings = [r for r in rings if len(r) >= 3]
                if rings and pp.area >= MIN_AREA:
                    shapes.append((1 if cls in SAND else 0, rings))
    shapes.sort(key=lambda s: (s[0], s[1][0][0][1] // 2560, s[1][0][0][0] // 2560, s[1]))
    ls.uint(len(shapes))
    for kind, rings in shapes:
        ls.uint(kind)
        ls.uint(len(rings))
        for r in rings:
            ls.points(r)

    # The grid (F1, #1569): per tile, in the buildings' order, its step from the previous tile, its district and its
    # buildings' count, then each building's cell within it ((cz & 3) * 4 + (cx & 3)).
    district = grid.district_of_tiles({t: v["buildings"] for t, v in tiles.items()})
    cs = Stream()
    cs.uint(len(tiles))
    ptx = ptz = 0
    for (tx, tz), v in tiles.items():
        cs.sint(tx - ptx)
        cs.sint(tz - ptz)
        ptx, ptz = tx, tz
        cs.uint(district[(tx, tz)])
        cs.uint(len(v["buildings"]))
        for b in v["buildings"]:
            cx, cz = b["cell"]
            cs.uint((cz & 3) * 4 + (cx & 3))
    districts = ",".join(f"{d['id']}:{d['slot']}:{d['chunk']}" for d in grid.DISTRICTS)
    streams = {"buildings": bs.b64(), "streets": ss.b64(), "landuse": ls.b64(), "ids": ",".join(ids), "cells": cs.b64(), "districts": districts}
    index = tile_index(tiles, district)
    lines_out = [
        "/**",
        " * Real Miami's blockout (docs/MIAMI-ISLAND.md, MI3): every built building as solid massing, the streets and the",
        " * grass and sand, on the lands Miami's zone builds. GENERATED by tools/miami/py/blockout.py: do not edit, rerun it.",
        " *",
        " * Not exported from the shared index and not in the client's first download: the client imports it inside its",
        " * lazy Miami chunk, the server when its Miami zone first wakes (`@game/shared/miami-blockout`). Decoded by",
        " * blockout.ts (the encoding is described there and in the generator).",
        " */",
        f"export const MIAMI_BLOCKOUT_DATA = {{",
    ]
    for k, v in streams.items():
        lines_out.append(f"  {k}: '{v}',")
    lines_out.append("} as const;")
    lines_out.append("")
    module = "\n".join(lines_out)
    if check:
        stale = [p.name for p, text in ((OUT, module), (TILE_INDEX, index)) if not p.exists() or p.read_text("utf-8") != text]
        if stale:
            print(f"stale: {', '.join(stale)} (run python3 blockout.py)", file=sys.stderr)
            return 1
        print(f"blockout-data.ts and tiles/index.json are current ({len(picked)} buildings in {len(tiles)} tiles)")
        return 0
    OUT.write_text(module)
    TILE_INDEX.parent.mkdir(parents=True, exist_ok=True)
    TILE_INDEX.write_text(index, "utf-8")
    size = OUT.stat().st_size
    print(f"buildings: {len(picked)} ({prisms} prisms, {vertices} vertices, {roofed} built to a landmark roof window); skipped {skipped}; dropped off the lands: {len(dropped)}")
    for d in dropped:
        print(f"  dropped {d[0]} at ({d[1]}, {d[2]}) [{d[3]}]")
    print(f"streets: {len(kept)} lines ({sum(1 for k in kept if k[0] == 0)} asphalt, {sum(1 for k in kept if k[0] == 1)} paving), {sum(len(k[2]) for k in kept)} points; items cut: {cut}")
    print(f"landuse: {len(shapes)} polygons ({sum(1 for s in shapes if s[0] == 0)} grass, {sum(1 for s in shapes if s[0] == 1)} sand)")
    print(f"stream bytes: " + ", ".join(f"{k} {len(v)}" for k, v in streams.items()) + f"; file {size} bytes")
    print(f"tiles: {len(tiles)}; by district: " + ", ".join(f"{d['id']} {sum(1 for t in tiles if district[t] == i)}" for i, d in enumerate(grid.DISTRICTS)))
    return 0


def tile_index(tiles, district) -> str:
    """assets/miami/tiles/index.json (docs/miami/ARCHITECTURE.md section 4): the districts as sets of tiles, and per tile
    its district, the box round its buildings' prisms ([x0, z0, x1, z1, top], world metres), its building count and its
    collider triangles. Generated with blockout-data.ts, in world tiles and metres like it (a move re-runs this:
    reframe.py); records the origin it was written at (`worldOrigin`, which reframe.py checks a move against). One
    tile a line, so a diff reads."""
    def num(v):
        return repr(round(v / 10, 1)) if v % 10 else str(v // 10)
    rows = []
    for (tx, tz), v in sorted(tiles.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        b = v["box"]
        rows.append(f'{{"t":[{tx},{tz}],"district":{district[(tx, tz)]},"bounds":[{",".join(num(n) for n in b)}],"buildings":{len(v["buildings"])},"colliderTris":{v["tris"]}}}')
    ds = []
    for i, d in enumerate(grid.DISTRICTS):
        ts = sorted((t for t in tiles if district[t] == i), key=lambda t: (t[1], t[0]))
        ds.append(f'{{"id":"{d["id"]}","slot":{d["slot"]},"chunk":"{d["chunk"]}","tiles":[{",".join(f"[{x},{z}]" for x, z in ts)}]}}')
    return (
        f'{{"version":1,"cell":{grid.CELL},"tile":{grid.TILE},"worldOrigin":[{frame.MIAMI_ORIGIN[0]!r},{frame.MIAMI_ORIGIN[1]!r}],\n'
        '"districts":[\n' + ",\n".join(ds) + '\n],\n"tiles":[\n' + ",\n".join(rows) + "\n]}\n"
    )


if __name__ == "__main__":
    sys.exit(main("--check" in sys.argv[1:]))
