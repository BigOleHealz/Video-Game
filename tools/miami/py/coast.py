"""MI3: Miami's coast as game land (docs/MIAMI-ISLAND.md sections 7 and 10).

Reads the shipped NOAA CUSP shoreline (assets/miami/shoreline.json) and OSM beach land use (assets/miami/landuse.json)
and writes packages/shared/src/world/miami/coast-data.ts: every Miami land as one polygon, quantised to 0.1 m and
delta-encoded, in a fixed order. Deterministic: the same inputs give the same file, byte for byte.

    cd tools/miami/py && python3 coast.py            # writes coast-data.ts, prints the land table and the checks
    python3 coast.py --plot /tmp/coast.png           # and a plot of the lands to eyeball the names

What it does (docs/miami/approximations.md, "Phase notes", lists what this approximates):
- Miami Beach (CUSP 28815, clipped at the sea's north wall) is split into the urban land and the Atlantic beach. The
  beach is the OSM 'beach' polygons along the Atlantic and the OSM 'sand' dunes behind them (Lummus Park east of the
  Beachwalk), gaps up to DUNE_GAP closed, swept east to the CUSP waterline and cut by the CUSP polygon, so the urban
  edge is the dune / Beachwalk line and the sand runs out to the real waterline.
- The mainland's CUSP tile is clipped with straight fake coasts across Downtown/Overtown (north) and Little Havana (west).
  Each is filled out to the sea's walls (its west, north and south ones: frame.SEA_LOCAL) with the triangle it cuts off. The Miami River stays
  water: it splits the mainland into Downtown (north of it), Spring Garden (between the river and Wagner Creek) and
  Brickell (south of it).
- The islands without data yet (Watson, the Venetians, Palm, Hibiscus, Star, Dodge, Fisher...) are their CUSP
  polygons as they are. Virginia Key's clipped pieces (28613-1-1#0..#3: tile-clip artifacts with fake diagonal coasts)
  and slivers under 2,000 m2 are left out.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import frame
import shapely
import shapely.affinity
import shapely.validation
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[3]
SHORE = ROOT / "assets" / "miami" / "shoreline.json"
LANDUSE = ROOT / "assets" / "miami" / "landuse.json"
BUILDINGS = ROOT / "assets" / "miami" / "buildings.json"
STREETS = ROOT / "assets" / "miami" / "streets.json"
OUT = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "coast-data.ts"
# The lands' names, kinds, octagons and centroids: small, in the first download (lands.ts); the rings above load lazily.
OUT_LANDS = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "coast-lands.ts"

# The Miami sea's walls (world metres, frame.ts MIAMI_SEA).
# The Miami sea's walls in world metres: frame.SEA_LOCAL moved by MIAMI_ORIGIN (x -3600..5360, z -10388..-4788).
WEST, NORTH, EAST, SOUTH = (frame.SEA_LOCAL[0] + frame.MIAMI_ORIGIN[0], frame.SEA_LOCAL[1] + frame.MIAMI_ORIGIN[1],
                            frame.SEA_LOCAL[2] + frame.MIAMI_ORIGIN[0], frame.SEA_LOCAL[3] + frame.MIAMI_ORIGIN[1])
MIN_AREA = 2000.0
# Gaps up to this (m) between the beach and the dunes behind it are closed (the closing's radius is half of it).
DUNE_GAP = 40.0
QUANT = 0.1
# Left out: Virginia Key's tile-clipped pieces (fake diagonal coasts).
LEAVE_OUT = {f"cusp-20261022-28613-1-1#{i}" for i in range(4)}
CUSP = "cusp-20261022-"

# Names for the islands without data yet, by CUSP record (checked by plotting: --plot). Pieces not named here are
# 'Miami islet N', numbered in the order written.
ISLAND_NAMES = {
    "28729-1-1": "Watson Island",  # with the MacArthur Causeway's fill strip east to Terminal Island
    "28712-1-1": "Palm Island",
    "28713-1-1": "Hibiscus Island",
    "28696-1-1": "Star Island",
    "28714-1-1": "Flagler Memorial Island",
    "28699-1-1": "Dodge Island",  # PortMiami
    "28614-1-1": "Fisher Island",
    # The Venetian Islands, west to east (by position; MI4/MI11 check them against a map).
    "28744-1-1": "Biscayne Island",
    "28749-1-1": "San Marco Island",
    "28752-1-1": "San Marino Island",
    "28754-1-1": "Di Lido Island",
    "28753-1-1": "Rivo Alto Island",
    "28751-1-1": "Belle Isle",
    # Miami Beach north of the Collins Canal (clipped at the sea's north wall).
    "28768-1-1": "Miami Beach north of Collins Canal",
    "28593-1-1": "Rickenbacker Causeway west",
}


def load(path):
    """A Miami data file placed in the world (it is packet-local, #1644; coast-data.ts is world metres)."""
    return frame.load_placed(path)


def polygon(points):
    p = Polygon(points)
    return p if p.is_valid else p.buffer(0)


def parts(g):
    if g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, MultiPolygon):
        return list(g.geoms)
    return [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]


def only_polygon(g, what):
    ps = [p for p in parts(g) if p.area >= 1.0]
    ps.sort(key=lambda p: -p.area)
    if not ps:
        raise SystemExit(f"{what}: empty")
    small = sum(p.area for p in ps[1:])
    if small > 50:
        raise SystemExit(f"{what}: {len(ps)} pieces, {small:.0f} m2 besides the largest")
    return ps[0]


def wall_corner_fill(poly, what):
    """The triangle a straight clip edge (one end on one sea wall, the other on another) cuts off with the walls' corner."""
    pts = list(poly.exterior.coords)[:-1]
    n = len(pts)
    on = lambda p: (abs(p[0] - WEST) < 0.01 and "w") or (abs(p[1] - NORTH) < 0.01 and "n") or (abs(p[1] - SOUTH) < 0.01 and "s") or None
    fills = []
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        if math.dist(a, b) < 1000:
            continue
        wa, wb = on(a), on(b)
        if not wa or not wb or wa == wb:
            continue
        walls = {wa, wb}
        corner = (WEST, NORTH) if walls == {"w", "n"} else (WEST, SOUTH) if walls == {"w", "s"} else None
        if corner is None:
            raise SystemExit(f"{what}: clip edge between walls {walls}")
        fills.append(Polygon([a, b, corner]))
        print(f"  fill {what}: clip edge {a} -> {b}, {math.dist(a, b):.0f} m, corner {corner}")
    if not fills:
        raise SystemExit(f"{what}: no clip edge found")
    return fills


def sweep_east(poly, run):
    """The polygon swept `run` metres east (its Minkowski sum with a horizontal segment): every edge's sweep, and both ends."""
    out = [poly, shapely.affinity.translate(poly, run, 0)]
    for ring in [poly.exterior, *poly.interiors]:
        c = list(ring.coords)
        for a, b in zip(c, c[1:]):
            q = Polygon([a, b, (b[0] + run, b[1]), (a[0] + run, a[1])])
            if q.area > 1e-6:
                out.append(q.buffer(0))
    return unary_union(out)


def quantise(poly):
    """Ring vertices to 0.1 m (no closing point), counter-clockwise on a north-up map like the sources (negative
    shoelace in raw x, z), with repeats dropped."""
    # Snapped to the 0.1 m grid the way GEOS keeps it valid (a sliver where the beach meets the town would cross itself).
    poly = only_polygon(shapely.set_precision(poly, QUANT), "quantised")
    ring = shapely.geometry.polygon.orient(poly, sign=1.0).exterior.coords[:-1]
    # orient(sign=1) gives a positive shoelace in (x, z); the sources' convention is negative: reverse.
    ring = list(reversed(ring))
    q = []
    for x, z in ring:
        p = (round(x / QUANT), round(z / QUANT))
        if not q or q[-1] != p:
            q.append(p)
    while len(q) > 1 and q[0] == q[-1]:
        q.pop()
    # Start at the lowest (x, z) vertex so a rerun with a rotated ring writes the same file.
    k = min(range(len(q)), key=lambda i: q[i])
    return q[k:] + q[:k]


def encode(q):
    d = [q[0][0], q[0][1]]
    for (ax, az), (bx, bz) in zip(q, q[1:]):
        d += [bx - ax, bz - az]
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--plot")
    args = ap.parse_args()

    shore = {it["id"]: it for it in load(SHORE)["items"]}
    cusp = lambda key: polygon(shore[CUSP + key]["points"])

    lands = []  # (name, kind, source, polygon)

    # Miami Beach and its Atlantic beach.
    beach_src = cusp("28815-1-1")
    uses = load(LANDUSE)["items"]
    beach_items = [it for it in uses if it.get("class") == "beach" and "outline" in it and polygon(it["outline"]).intersects(beach_src) and polygon(it["outline"]).centroid.x > frame.MIAMI_ORIGIN[0] - 100]
    atlantic = [polygon(it["outline"]) for it in beach_items]
    # The dunes behind the beach (OSM 'sand' in Lummus Park, east of the Beachwalk) go with it, so the town's edge is the
    # dune line, not the open sand's.
    near = unary_union(atlantic).buffer(DUNE_GAP)
    dune_items = [it for it in uses if it.get("class") == "sand" and "outline" in it and polygon(it["outline"]).area > 1000 and polygon(it["outline"]).intersects(near)]
    beach_items += dune_items
    atlantic += [polygon(it["outline"]) for it in dune_items]
    print(f"Atlantic beach and dune polygons: {len(atlantic)} ({', '.join(it['osm'] for it in beach_items)}), {sum(b.area for b in atlantic):.0f} m2")
    close = DUNE_GAP / 2
    u = unary_union(atlantic).buffer(close, join_style="mitre").buffer(-close, join_style="mitre")
    u = only_polygon(u, "beach union")
    sand = only_polygon(sweep_east(u, 700).intersection(beach_src), "sand")
    sand = Polygon(sand.exterior)
    urban_parts = sorted(parts(beach_src.difference(sand)), key=lambda p: -p.area)
    urban = urban_parts[0]
    for p in urban_parts[1:]:
        # Crumbs between the sand and the sea (the sweep's edge): they go to the sand.
        print(f"  urban crumb {p.area:.0f} m2 at {p.centroid.x:.0f},{p.centroid.y:.0f} -> sand")
        sand = only_polygon(sand.union(p), "sand+crumb")
    urban = Polygon(urban.exterior)
    lands.append(("Miami Beach", "land", "28815-1-1 less the beach", urban))
    lands.append(("Miami Beach sand", "sand", "28815-1-1 and OSM beach " + "+".join(sorted(it["osm"] for it in beach_items)), sand))
    lands.append((ISLAND_NAMES["28768-1-1"], "land", "28768-1-1", cusp("28768-1-1")))

    # The mainland: the river splits it.
    north = cusp("261455-1-1#0")
    downtown = only_polygon(unary_union([north, *wall_corner_fill(north, "Downtown")]), "Downtown")
    south = cusp("261455-1-2")
    brickell = only_polygon(unary_union([south, *wall_corner_fill(south, "Brickell")]), "Brickell")
    lands.append(("Downtown Miami", "land", "261455-1-1#0 + fill to the walls", Polygon(downtown.exterior)))
    lands.append(("Spring Garden", "land", "261455-1-1#1", cusp("261455-1-1#1")))
    lands.append(("Brickell", "land", "261455-1-2 + fill to the west wall", Polygon(brickell.exterior)))
    lands.append(("Brickell Key", "land", "28615-1-1", cusp("28615-1-1")))

    # Every other piece: islands without data yet, as flat slabs.
    used = {"28815-1-1", "28768-1-1", "261455-1-1#0", "261455-1-1#1", "261455-1-2", "28615-1-1"}
    rest = []
    for id_, it in shore.items():
        key = id_[len(CUSP):]
        if key in used or id_ in LEAVE_OUT:
            continue
        p = polygon(it["points"])
        if p.area < MIN_AREA:
            continue
        rest.append((key, p))
    named = [(ISLAND_NAMES[k], k, p) for k, p in rest if k in ISLAND_NAMES]
    order = [n for n in ISLAND_NAMES.values()]
    named.sort(key=lambda t: order.index(t[0]))
    unnamed = sorted([(k, p) for k, p in rest if k not in ISLAND_NAMES], key=lambda t: (-t[1].area, t[0]))
    for name, key, p in named:
        lands.append((name, "land", key, p))
    for i, (key, p) in enumerate(unnamed, 1):
        lands.append((f"Miami islet {i}", "land", key, p))
    missing = set(ISLAND_NAMES) - used - {k for _, k, _ in named}
    if missing:
        raise SystemExit(f"named pieces not found: {missing}")

    # Quantise and check.
    out = []
    for name, kind, src, p in lands:
        q = quantise(p)
        qp = Polygon([(x * QUANT, z * QUANT) for x, z in q])
        if not qp.is_valid:
            raise SystemExit(f"{name}: invalid after quantising: {shapely.validation.explain_validity(qp)}")
        dev = p.hausdorff_distance(qp)
        out.append((name, kind, src, q, qp))
        print(f"{name:40s} {kind:5s} {len(q):5d} verts {qp.area / 1e4:9.2f} ha  box x {qp.bounds[0]:7.0f}..{qp.bounds[2]:7.0f} z {qp.bounds[1]:6.0f}..{qp.bounds[3]:6.0f}  dev {dev:.2f} m  ({src})")
    for i in range(len(out)):
        for j in range(i + 1, len(out)):
            a, b = out[i][4], out[j][4]
            if a.intersects(b) and a.intersection(b).area > 0.5:
                raise SystemExit(f"{out[i][0]} overlaps {out[j][0]} by {a.intersection(b).area:.1f} m2")

    check(out)

    lines = [
        "/**",
        " * Miami's coast as game land (docs/MIAMI-ISLAND.md, MI3): every Miami land's polygon, from NOAA CUSP (assets/miami/shoreline.json)",
        " * and the OSM beach (assets/miami/landuse.json). GENERATED by tools/miami/py/coast.py: do not edit, rerun it.",
        " *",
        " * Each `d` is the ring in decimetres, world frame, counter-clockwise on a north-up map, no closing point: the first",
        " * vertex, then each next one as a step from the one before ('x0,z0,dx1,dz1,...'). lands.ts decodes it. (A string,",
        " * not an array literal: a literal's boilerplate stays in every process's heap.)",
        " */",
        "export interface CoastPiece {",
        "  name: string;",
        "  kind: 'land' | 'sand';",
        "  /** CUSP record(s) and what was done to them. */",
        "  source: string;",
        "  d: string;",
        "}",
        "",
        "export const COAST_PIECES: readonly CoastPiece[] = [",
    ]
    for name, kind, src, q, _ in out:
        lines.append(f"  {{ name: {json.dumps(name)}, kind: '{kind}', source: {json.dumps(src)}, d: '{','.join(str(v) for v in encode(q))}' }},")
    lines.append("];")
    lines.append("")
    OUT.write_text("\n".join(lines))
    print(f"wrote {OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1024:.1f} KB, {sum(len(o[3]) for o in out)} vertices, {len(out)} lands")

    lines = [
        "/**",
        " * Miami's lands in brief (docs/MIAMI-ISLAND.md, MI3): what lands.ts needs before the coast's rings (coast-data.ts, a",
        " * lazy chunk on the client) are in. GENERATED by tools/miami/py/coast.py with coast-data.ts: do not edit, rerun it.",
        " *",
        " * One row a land, in coast-data.ts's order, all in decimetres, world frame: the ring's box (west, east, north, south),",
        " * the least and most of x + z and of x - z over it (its 8-sided hull: a stand-in outline that holds the whole land,",
        " * so a distance to it never overshoots the coast's), and its area centroid (x, z).",
        " */",
        "export const COAST_LANDS: readonly (readonly [name: string, kind: 'land' | 'sand', ...dm: number[]])[] = [",
    ]
    for name, kind, src, q, qp in out:
        xs = [x for x, _ in q]
        zs = [z for _, z in q]
        s = [x + z for x, z in q]
        d = [x - z for x, z in q]
        c = qp.centroid
        row = [min(xs), max(xs), min(zs), max(zs), min(s), max(s), min(d), max(d), round(c.x / QUANT), round(c.y / QUANT)]
        lines.append(f"  [{json.dumps(name)}, '{kind}', {', '.join(str(v) for v in row)}],")
    lines.append("];")
    lines.append("")
    OUT_LANDS.write_text("\n".join(lines))
    print(f"wrote {OUT_LANDS.relative_to(ROOT)}: {OUT_LANDS.stat().st_size / 1024:.1f} KB")

    if args.plot:
        plot(out, args.plot)


def check(out):
    """Nothing real in the water: OSM buildings' centres and street points on the Miami lands."""
    land = unary_union([o[4] for o in out]).buffer(0.5)
    shapely.prepare(land)
    b = load(BUILDINGS)
    wet = []
    for it in b["items"]:
        o = it.get("outline")
        if not o or len(o) < 3:
            continue
        c = Polygon(o).representative_point()
        if not land.contains(c):
            wet.append((it["id"], round(c.x), round(c.y)))
    print(f"buildings with their centre in the water: {len(wet)} of {len(b['items'])}: {wet[:12]}")
    s = load(STREETS)
    wet_s = 0
    total = 0
    samples = []
    for it in s["items"]:
        p = it.get("points")
        if not p or len(p) < 2 or it.get("bridge") or it.get("class") in ("ferry",):
            continue
        line = LineString(p)
        for k in range(0, int(line.length // 25) + 1):
            pt = line.interpolate(k * 25)
            total += 1
            if not land.contains(pt):
                wet_s += 1
                if len(samples) < 10:
                    samples.append((it.get("name"), it.get("class"), round(pt.x), round(pt.y)))
    print(f"street samples in the water (bridges left out): {wet_s} of {total}: {samples}")


def plot(out, path):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(18, 12))
    for name, kind, _, _, p in out:
        xs, zs = p.exterior.xy
        ax.fill(xs, zs, color="khaki" if kind == "sand" else "yellowgreen", alpha=0.6)
        ax.plot(xs, zs, lw=0.4, color="k")
        c = p.representative_point()
        ax.text(c.x, c.y, name, fontsize=7)
    ax.set_aspect("equal")
    ax.invert_yaxis()
    ax.grid(True)
    plt.savefig(path, dpi=80)


if __name__ == "__main__":
    main()
