"""Bakes what the game reads of Miami's crossings off the coast, once, offline (F2 #1570, docs/miami/ARCHITECTURE.md §5).

crossings.py measures each carriageway (OSM plan, NOAA LiDAR profile). What the game makes of it over Miami's lands
used to be worked out at run time from the land outlines, and the client could still hold MI1's stand-in hulls when
its crossings were built, so its decks eased to the street in other places than the server's and prediction snapped
back on the approaches. Now this script works it out against the coast the game ships (coast-data.ts, written by
coast.py) and writes it into the data, so the run time never tests a land:

    sections  [[s0, s1, kind]]: 'bridge' (piers: OSM's bridge ranges, short fills between them joined), 'fill' (the
              causeway's bank over water), 'land' (on a street)
    road      runs of [[s, game y]] where the road is not its measured height: pits the LiDAR ground (class 2) shows
              under a deck OSM doesn't flag as a bridge (an overpass, a flyover's end: 15 to 30 % walls no road has)
              are left out of the profile until nothing ground-sampled is steeper than PIT_GRADE; and on
              land, within STREET_FULL of the street, the road comes down to the street (y 0 until #1571's ground),
              easing back up to its height at the shore over BLEND metres or more (never steeper than EASE_GRADE on
              average), so the deck meets the water's edge at its measured height with no step; and an open end that
              is on land comes down to its street (it runs on into MI3's streets at y 0), no steeper than END_GRADE,
              even where that lowers the end of a bridge (docs/miami/approximations.md: the land is flat until #1571)
    landings  per coast land, the edges of its ring the crossings' roads cross: 0 no seawall at all (the road comes
              down onto the land there), 2 the parapet without the invisible rail over it (a deck passes over it,
              below the rail's top); an edge a deck clears entirely keeps its wall

It writes them into assets/miami/crossings.json and the game's module packages/shared/src/world/miami/crossings-data.ts
(the runtime fields of crossings.json, minified, and the landings). Rerun after coast.py or crossings.py (crossings.py
runs it itself); no network:

    cd tools/miami/py && python3 crossings_bake.py

The constants below are the game's (shared viaduct.ts, water.ts, physics.ts, world/miami/frame.ts and crossings.ts);
a test there checks the bake against the shipped coast and these numbers.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CROSSINGS = ROOT / "assets" / "miami" / "crossings.json"
COAST = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "coast-data.ts"
OUT_TS = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "crossings-data.ts"

VIADUCT_STEP = 4.0          # viaduct.ts: the centreline's station spacing
MIN_FILL = 30.0             # crossings.ts: a fill shorter than this between bridges is more bridge
STREET_SNAP = 1.0           # within this over the street the road is laid on it
STREET_FULL = 3.0           # above this over the street it keeps its measured height
STREET_LIFT = 0.03          # the road's surface over the land's
BLEND = 40.0                # m along the road from the shore (at least) over which a road on land comes down to the street
EASE_GRADE = 0.04           # ...or longer, so that ease is never steeper than this on average (its steepest is 1.5x)
END_GRADE = 0.079          # an open end on land meets its street: the road comes down to it no steeper than this
PIT_GRADE = 0.08            # LiDAR ground samples steeper than this to a neighbour are ground beside or under the road
MSL_NAVD88 = -0.25          # frame.ts
SEA_Y = -0.9                # water.ts WATER_LEVEL
SEAWALL_TOP = 0.55          # water.ts
RAIL_TOP = SEAWALL_TOP + 20  # physics.ts RAIL_HEIGHT over the parapet
CLEAR = 0.3                 # what a deck's underside keeps over the parapet or the rail to leave it standing
UNDER = 2.5                 # a deck's underside less than this over the parapet takes the parapet away too
GIRDER_DEPTH = {"box": 2.2, "beams": 1.3}
MARGIN = 1.0                # m past the road's edge a seawall edge still counts as crossed


def game_y(navd88: float) -> float:
    return SEA_Y + navd88 - MSL_NAVD88


def interp(table, s):
    if s <= table[0][0]:
        return table[0][1]
    if s >= table[-1][0]:
        return table[-1][1]
    lo, hi = 0, len(table) - 1
    while hi - lo > 1:
        mid = (lo + hi) >> 1
        if table[mid][0] <= s:
            lo = mid
        else:
            hi = mid
    a, b = table[lo], table[hi]
    t = (s - a[0]) / ((b[0] - a[0]) or 1)
    return a[1] + (b[1] - a[1]) * t


# ---------------------------------------------------------------- the coast as the game has it

def coast_rings():
    """[(name, kind, ring)] from coast-data.ts, decoded as lands.ts decodes it (decimetre steps to metres)."""
    text = COAST.read_text("utf-8")
    out = []
    for m in re.finditer(r"\{ name: \"([^\"]+)\", kind: '(\w+)', source: \"[^\"]*\", d: '([^']+)' \}", text):
        d = [int(v) for v in m[3].split(",")]
        x, z = d[0], d[1]
        ring = [(x / 10, z / 10)]
        for k in range(2, len(d) - 1, 2):
            x += d[k]
            z += d[k + 1]
            ring.append((x / 10, z / 10))
        out.append((m[1], m[2], ring))
    if not out:
        raise SystemExit(f"no coast pieces in {COAST}")
    return out


class Coast:
    def __init__(self, rings):
        self.rings = rings
        self.boxes = [(min(x for x, _ in r), max(x for x, _ in r), min(z for _, z in r), max(z for _, z in r)) for _, _, r in rings]

    def inside(self, x, z) -> bool:
        """On any Miami land or its sand (crossings.ts onLand: onLandOrWall with no pad)."""
        for (w, e, n, s), (_, _, ring) in zip(self.boxes, self.rings):
            if x < w or x > e or z < n or z > s:
                continue
            c = False
            j = len(ring) - 1
            for i in range(len(ring)):
                xi, zi = ring[i]
                xj, zj = ring[j]
                if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
                    c = not c
                j = i
            if c:
                return True
        return False


# ---------------------------------------------------------------- a carriageway over it

def resample(points):
    """crossings.ts resample: every VIADUCT_STEP m or less, keeping each vertex, with its distance along."""
    out = [(points[0][0], points[0][1], 0.0)]
    run = 0.0
    for i in range(1, len(points)):
        ax, az = points[i - 1]
        bx, bz = points[i]
        L = math.hypot(bx - ax, bz - az)
        if L < 1e-6:
            continue
        n = max(1, math.ceil(L / VIADUCT_STEP))
        for k in range(1, n + 1):
            out.append((ax + (bx - ax) * k / n, az + (bz - az) * k / n, run + L * k / n))
        run += L
    return out


def sections_of(cw, path, coast):
    def in_bridge(s):
        return any(a <= s <= b for a, b in cw["bridges"])

    raw = []
    for p, q in zip(path, path[1:]):
        mid = (p[2] + q[2]) / 2
        kind = "bridge" if in_bridge(mid) else "land" if coast.inside((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) else "fill"
        if raw and raw[-1][2] == kind:
            raw[-1][1] = q[2]
        else:
            raw.append([p[2], q[2], kind])
    for i, r in enumerate(raw):
        near_bridge = (i > 0 and raw[i - 1][2] == "bridge") or (i + 1 < len(raw) and raw[i + 1][2] == "bridge")
        if r[2] == "fill" and r[1] - r[0] < MIN_FILL and near_bridge:
            r[2] = "bridge"
    out = []
    for r in raw:
        if out and out[-1][2] == r[2]:
            out[-1][1] = r[1]
        else:
            out.append(list(r))
    return [[round(a, 2), round(b, 2), k] for a, b, k in out]


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def road_runs(cw, path, sections):
    """Where the road isn't its measured height: runs of [s, game y], each with a measured station either side."""
    prof = [(s, h) for s, h, *_ in cw["profile"]]
    measured = [game_y(interp(prof, p[2])) for p in path]
    clean = without_pits(cw["profile"])
    lifted = [game_y(interp(clean, p[2])) for p in path]
    # On land: in a land section (the sections' own test, so the ease and the kinds never disagree at a boundary).
    land = [any(a - 0.01 <= p[2] <= b + 0.01 and k == "land" for a, b, k in sections) for p in path]
    # Distance along the road from each station on land to the nearest one off it (the shore).
    shore = [math.inf] * len(path)
    last = None
    for i, p in enumerate(path):
        if not land[i]:
            last = p[2]
        elif last is not None:
            shore[i] = p[2] - last
    last = None
    for i in range(len(path) - 1, -1, -1):
        if not land[i]:
            last = path[i][2]
        elif last is not None:
            shore[i] = min(shore[i], last - path[i][2])
    # The road's height at the shore nearest each station on land (where its ease down to the street starts).
    shore_h = [0.0] * len(path)
    last = None
    for i in range(len(path)):
        if not land[i]:
            last = lifted[i]
        elif last is not None:
            shore_h[i] = last
    last = None
    for i in range(len(path) - 1, -1, -1):
        if not land[i]:
            last = (path[i][2], lifted[i])
        elif last is not None and last[0] - path[i][2] <= shore[i] + 1e-9:
            shore_h[i] = last[1]
    ys = []
    for i, p in enumerate(path):
        y = lifted[i]
        if land[i]:
            ground = 0.0  # TODO(#1571): miamiGroundY
            e = y - ground
            if e >= STREET_FULL:
                street = y
            elif e <= STREET_SNAP:
                street = ground + STREET_LIFT
            else:
                t = (e - STREET_SNAP) / (STREET_FULL - STREET_SNAP)
                street = ground + STREET_LIFT + (y - ground - STREET_LIFT) * t * t * (3 - 2 * t)
            # From the shore the road eases down to the street over BLEND m or more (no step where the deck meets the
            # land, and no ramp steeper than EASE_GRADE on average).
            blend = max(BLEND, (shore_h[i] - street) / EASE_GRADE) if shore[i] < math.inf else BLEND
            w = smooth(shore[i] / blend)
            y = y + (street - y) * w
        ys.append(y)
    # Open ends on land meet the street: nothing higher than a ramp at END_GRADE up from it.
    lowered = 0.0
    for e, i_end in ((0, 0), (1, len(path) - 1)):
        if cw["ends"][e] != "open" or not land[i_end]:
            continue
        for i, p in enumerate(path):
            cap = STREET_LIFT + END_GRADE * abs(p[2] - path[i_end][2])
            if ys[i] > cap:
                if not land[i]:
                    lowered = max(lowered, ys[i] - cap)
                ys[i] = cap
    if lowered > 0.05:
        print(f"  {cw['id']}: its end's ramp to the street lowers a deck by up to {lowered:.2f} m", file=sys.stderr)
    runs = []
    cur = None
    for i, p in enumerate(path):
        off = abs(ys[i] - measured[i]) > 0.001
        if off:
            if cur is None:
                cur = [[p[2], ys[i]]] if i == 0 else [[path[i - 1][2], ys[i - 1]], [p[2], ys[i]]]
                runs.append(cur)
            else:
                cur.append([p[2], ys[i]])
        elif cur is not None:
            cur.append([p[2], ys[i]])
            cur = None
    return [thin([[round(s, 2), round(y, 3)] for s, y in r]) for r in runs], ys


def thin(run, tol=0.002):
    """The run with every station linear interpolation between its kept neighbours already gives (within tol) left out."""
    keep = [run[0]]
    i = 0
    while i < len(run) - 1:
        j = i + 1
        # Reach as far as a straight line from run[i] still passes within tol of every station between.
        while j + 1 < len(run):
            a, b = run[i], run[j + 1]
            ok = all(abs(a[1] + (b[1] - a[1]) * (run[k][0] - a[0]) / ((b[0] - a[0]) or 1) - run[k][1]) <= tol for k in range(i + 1, j + 1))
            if not ok:
                break
            j += 1
        keep.append(run[j])
        i = j
    return keep


def without_pits(profile):
    """
    The profile [(s, navd88)] less its ground pits: while any two neighbouring samples are steeper than PIT_GRADE, the
    lower of the pair is dropped if it is LiDAR ground (G) or interpolated (I); deck samples (D, E, A) always stay.
    """
    pts = [(s, h, c) for s, h, c in profile]
    while True:
        drop = None
        for k in range(len(pts) - 1):
            (s0, h0, c0), (s1, h1, c1) = pts[k], pts[k + 1]
            if abs(h1 - h0) <= PIT_GRADE * (s1 - s0):
                continue
            low, code = (k, c0) if h0 < h1 else (k + 1, c1)
            if code in ("G", "I") and 0 < low < len(pts) - 1:
                drop = low
                break
        if drop is None:
            return [(s, h) for s, h, _ in pts]
        del pts[drop]


def seg_dist(ax, az, bx, bz, cx, cz, dx, dz):
    """Least distance between segments ab and cd in plan."""
    def pt(px, pz, qx, qz, rx, rz):
        vx, vz = rx - qx, rz - qz
        L2 = vx * vx + vz * vz
        t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((px - qx) * vx + (pz - qz) * vz) / L2))
        return math.hypot(px - (qx + vx * t), pz - (qz + vz * t))

    def cross(ox, oz, px, pz, qx, qz):
        return (px - ox) * (qz - oz) - (pz - oz) * (qx - ox)

    d1, d2 = cross(ax, az, bx, bz, cx, cz), cross(ax, az, bx, bz, dx, dz)
    d3, d4 = cross(cx, cz, dx, dz, ax, az), cross(cx, cz, dx, dz, bx, bz)
    if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)):
        return 0.0
    return min(pt(ax, az, cx, cz, dx, dz), pt(bx, bz, cx, cz, dx, dz), pt(cx, cz, ax, az, bx, bz), pt(dx, dz, ax, az, bx, bz))


def landings(crossings, coast):
    """Per land, {edge index: mode} for the seawall edges the crossings' roads cross (0 open, 2 parapet only)."""
    roads = []  # (path, ys, half width + margin, girder depth)
    for c, cw, path, ys in crossings:
        span = span_of(c)
        roads.append((path, ys, cw["widthM"] / 2 + MARGIN, GIRDER_DEPTH[span["girder"]]))
    out = {}
    for (name, kind, ring), (w, e, n, s) in zip(coast.rings, coast.boxes):
        if kind == "sand":
            continue
        edges = {}
        for path, ys, reach, depth in roads:
            xs = [p[0] for p in path]
            zs = [p[1] for p in path]
            if max(xs) + reach < w or min(xs) - reach > e or max(zs) + reach < n or min(zs) - reach > s:
                continue
            for i in range(len(ring)):
                bx, bz = ring[i - 1]
                ax, az = ring[i]
                ew, ee, en, es = min(ax, bx) - reach, max(ax, bx) + reach, min(az, bz) - reach, max(az, bz) + reach
                for k in range(len(path) - 1):
                    p, q = path[k], path[k + 1]
                    if max(p[0], q[0]) < ew or min(p[0], q[0]) > ee or max(p[1], q[1]) < en or min(p[1], q[1]) > es:
                        continue
                    if seg_dist(p[0], p[1], q[0], q[1], bx, bz, ax, az) > reach:
                        continue
                    soffit = min(ys[k], ys[k + 1]) - depth
                    if soffit >= RAIL_TOP + CLEAR:
                        continue
                    mode = 2 if soffit >= SEAWALL_TOP + UNDER else 0
                    edges[i] = min(edges.get(i, mode), mode)
        if edges:
            out[name] = edges
    return out


def span_of(crossing):
    """crossings.ts spanOf: a named span if the crossing has one, else its default."""
    spans = crossing.get("spans") or {}
    named = next((v for k, v in spans.items() if k != "default"), None)
    return named or spans.get("default") or {"spanM": 30, "spanSource": "estimate", "girder": "beams"}


# ---------------------------------------------------------------- main

RUNTIME_DROP = ("controls", "osmWays", "widthSource", "deckOffsetM")


def main() -> int:
    coast = Coast(coast_rings())
    doc = json.loads(CROSSINGS.read_text("utf-8"))
    baked = []
    for c in doc["crossings"]:
        for cw in c["carriageways"]:
            path = resample(cw["points"])
            cw["sections"] = sections_of(cw, path, coast)
            cw["road"], ys = road_runs(cw, path, cw["sections"])
            baked.append((c, cw, path, ys))
            kinds = {}
            for a, b, k in cw["sections"]:
                kinds[k] = kinds.get(k, 0) + b - a
            print(f"{cw['id']:20s} " + "  ".join(f"{k} {v:6.0f} m" for k, v in kinds.items()) + f"  eased runs {len(cw['road'])}", file=sys.stderr)
    lands = landings(baked, coast)
    doc["meta"]["baked"] = "sections, road and the coast's landings by tools/miami/py/crossings_bake.py against coast-data.ts"
    CROSSINGS.write_text(json.dumps(doc, separators=(",", ":")) + "\n", "utf-8")
    for name, edges in lands.items():
        print(f"  seawall at landings: {name}: {len(edges)} edges ({sum(1 for v in edges.values() if v == 0)} open)", file=sys.stderr)

    runtime = {"crossings": [
        {**{k: v for k, v in c.items() if k != "carriageways"},
         "carriageways": [{k: v for k, v in cw.items() if k not in RUNTIME_DROP} for cw in c["carriageways"]]}
        for c in doc["crossings"]
    ]}
    body = json.dumps(runtime, separators=(",", ":"), ensure_ascii=True)
    js = body.replace("\\", "\\\\").replace("'", "\\'")
    land_rows = ",\n".join(f"  [{json.dumps(n)}, '{','.join(f'{i}:{m}' for i, m in sorted(e.items()))}']" for n, e in lands.items())
    OUT_TS.write_text(
        "/**\n"
        " * Miami's crossings as the game reads them (docs/MIAMI-ISLAND.md MI4, docs/miami/ARCHITECTURE.md §5): the runtime fields\n"
        " * of assets/miami/crossings.json, with their baked sections and road heights, and the coast's seawall edges at their\n"
        " * landings. GENERATED by tools/miami/py/crossings_bake.py: do not edit, rerun it.\n"
        " *\n"
        " * `json` is a string, not a literal (a literal's objects stay in every process's heap): decodeCrossings parses it\n"
        " * once a process, on the first wake. Imported only by the server's Miami zone and the client's lazy Miami chunks.\n"
        " */\n"
        "export const MIAMI_CROSSINGS_DATA = {\n"
        f"  json: '{js}',\n"
        "} as const;\n\n"
        "/**\n"
        " * Per coast land (coast-data.ts names), the edges of its ring a crossing's road crosses, 'edge:mode': 0 no seawall\n"
        " * (the road comes down onto the land), 2 the parapet without its invisible rail (a deck passes over it). Edge i runs\n"
        " * from vertex i - 1 to vertex i (water.ts coastWalls).\n"
        " */\n"
        "export const COAST_LANDINGS: readonly (readonly [land: string, edges: string])[] = [\n"
        f"{land_rows},\n"
        "];\n",
        "utf-8",
    )
    print(f"wrote {CROSSINGS.relative_to(ROOT)} and {OUT_TS.relative_to(ROOT)} ({OUT_TS.stat().st_size / 1024:.0f} KB)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
