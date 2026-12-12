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
              (then a design pass lays the whole profile on AASHTO vertical curves, no grade past MAX_GRADE, and two
              carriageways joined end to end meet at one height: design())
    shift     runs of [[s, m]]: how far right of its OSM line a twin carriageway stands, so twins that OSM draws closer
              than their decks' widths meet barrier to barrier on their divider (twin_shifts())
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

import frame

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CROSSINGS = ROOT / "assets" / "miami" / "crossings.json"
MANIFEST = HERE / "crossings-manifest.json"
COAST = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "coast-data.ts"
STREETS = ROOT / "assets" / "miami" / "streets.json"
OUT_TS = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "crossings-data.ts"

VIADUCT_STEP = 4.0          # viaduct.ts: the centreline's station spacing
MIN_FILL = 30.0             # crossings.ts: a fill shorter than this between bridges is more bridge
STREET_SNAP = 1.0           # within this over the street the road is laid on it
STREET_FULL = 3.0           # above this over the street it keeps its measured height
STREET_LIFT = 0.03          # the road's surface over the land's
BLEND = 40.0                # m along the road from the shore (at least) over which a road on land comes down to the street
EASE_GRADE = 0.04           # ...or longer, so that ease is never steeper than this on average (its steepest is 1.5x)
END_GRADE = 0.079          # an open end on land meets its street: the road comes down to it no steeper than this
DRIVABLE = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "service", "living_street")
PIT_GRADE = 0.08            # LiDAR ground samples steeper than this to a neighbour are ground beside or under the road
MSL_NAVD88 = -0.25          # frame.ts
SEA_Y = -0.9                # water.ts WATER_LEVEL
SEAWALL_TOP = 0.55          # water.ts
RAIL_TOP = SEAWALL_TOP + 20  # physics.ts RAIL_HEIGHT over the parapet
CLEAR = 0.3                 # what a deck's underside keeps over the parapet or the rail to leave it standing
UNDER = 2.5                 # a deck's underside less than this over the parapet takes the parapet away too
GIRDER_DEPTH = {"box": 2.2, "beams": 1.3, "slab": 0.6}
MARGIN = 1.0                # m past the road's edge a seawall edge still counts as crossed
MEDIAN_GAP = 0.1            # m between twin carriageways' barriers, back to back on their divider
TWIN_DY = 6.0               # decks this far apart in height pass over each other (girder + clearance): not twins
TWIN_HEADING = 0.866        # the low bridges' twins (F7 #1575) run within 30 degrees of each other; a road crossing isn't one
TWIN_REACH = 3.0            # m past their half widths a one-deck bridge's halves still count as side by side
TAPER = 25.0                # a twin's sideways shift comes on and off at 1 m per TAPER m (a lane shift's taper)
JOINT = 1.0                 # ends closer than this in plan are one road joined end to end
# Vertical curves (AASHTO K, m of curve per % of grade change, stopping sight distance): the road's slope may change by
# at most 1 % every K m, (crest, sag). Highways and causeways at 45 mph; city bridges, the Venetian and every junction's
# approach at 30 mph, their sags (lit streets) by the comfort rule, V^2/46.5 with V in km/h.
K_FAST = (18.6, 24.1)
K_CITY = (5.8, 5.0)
MAX_GRADE = 0.078           # no slope past this (END_GRADE's ramps are the steepest the bake lays)
STREET_REACH = 200.0        # m from the street: the approach to a junction, at city speed
RHO = 10.0                  # the design pass's ADMM step
ITERS = 20000
RUN_TOL = 0.01              # the road keeps its measured height where the baked one is within this (m)
RUN_JOIN = 30.0             # ...and is more than RUN_JOIN m from a station that isn't
CITY = ("drawbridge",)      # crossing kinds at city speed (and the ids in CITY_IDS)
CITY_IDS = ("venetian", "brickell-key-bridge")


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

ARC_STEP = 0.02             # crossings.ts: a rounded corner's stations turn at most this (rad)...
ARC_MIN_CHORD = 0.25        # ...and stand at least this far apart (m)


def resample(points):
    """
    crossings.ts resample: the OSM line as a smooth road, each vertex's corner rounded off with a circular arc tangent
    to both legs reaching half the shorter leg each way, sampled every ARC_STEP of turn, the straights every VIADUCT_STEP
    m or less; each station keeps its distance along the OSM line (an arc's stations share its tangent lengths evenly).
    """
    pts = [tuple(points[0])]
    for p in points:
        if math.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) >= 1e-6:
            pts.append(tuple(p))
    n = len(pts)
    out = [(pts[0][0], pts[0][1], 0.0)]
    if n < 2:
        return out
    seg = []
    for i in range(n - 1):
        L = math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
        seg.append((L, (pts[i + 1][0] - pts[i][0]) / L, (pts[i + 1][1] - pts[i][1]) / L))
    turn = [0.0] * n
    tan = [0.0] * n
    for i in range(1, n - 1):
        (_, ax, az), (_, bx, bz) = seg[i - 1], seg[i]
        turn[i] = math.atan2(ax * bz - az * bx, ax * bx + az * bz)
        if abs(turn[i]) > 1e-4:
            tan[i] = min(seg[i - 1][0], seg[i][0]) / 2
    run = 0.0
    for i in range(n - 1):
        L, ux, uz = seg[i]
        ax, az = pts[i]
        t0, t1 = tan[i], L - tan[i + 1]
        straight = t1 - t0
        if straight > 1e-6:
            m = max(1, math.ceil(straight / VIADUCT_STEP))
            for k in range(1, m + 1):
                t = t0 + straight * k / m
                out.append((ax + ux * t, az + uz * t, run + t))
        run += L
        T = tan[i + 1]
        if T <= 0:
            continue
        th = abs(turn[i + 1])
        side = 1.0 if turn[i + 1] > 0 else -1.0
        R = T / math.tan(th / 2)
        bx, bz = pts[i + 1][0] - ux * T, pts[i + 1][1] - uz * T
        nx, nz = -uz * side, ux * side
        m = max(1, min(math.ceil(th / ARC_STEP), math.ceil(R * th / ARC_MIN_CHORD)), math.ceil(R * th / VIADUCT_STEP))
        for k in range(1, m + 1):
            f = th * k / m
            a, b = R * math.sin(f), R * (1 - math.cos(f))
            out.append((bx + ux * a + nx * b, bz + uz * a + nz * b, run - T + 2 * T * k / m))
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


def road_heights(cw, path, sections, coast, joined, junctions=()):
    """
    The road's game y at each station before the design pass: the measured profile less its pits, eased to the street.
    `junctions` (metres along: a low bridge's at-grade junctions on land, F7 #1575) meet their street like an open end.
    """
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
            ground = 0.0  # MIAMI_GROUND_DATUM (world/miami/ground.ts, #1571): no field ships yet; read the DEM field once #1661 lands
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
        on_land = land[i_end] or coast.inside(path[i_end][0], path[i_end][1])
        if cw["ends"][e] != "open" or not on_land or (cw["id"], e) in joined:
            continue
        for i, p in enumerate(path):
            cap = STREET_LIFT + END_GRADE * abs(p[2] - path[i_end][2])
            if ys[i] > cap:
                if not land[i]:
                    lowered = max(lowered, ys[i] - cap)
                ys[i] = cap
    if lowered > 0.05:
        print(f"  {cw['id']}: its end's ramp to the street lowers a deck by up to {lowered:.2f} m", file=sys.stderr)
    lowered = 0.0
    for sj in junctions:
        for i, p in enumerate(path):
            cap = STREET_LIFT + END_GRADE * abs(p[2] - sj)
            if ys[i] > cap:
                if not land[i]:
                    lowered = max(lowered, ys[i] - cap)
                ys[i] = cap
    if junctions:
        print(f"  {cw['id']}: street junctions on land at {[round(v) for v in junctions]} m"
              + (f" lower a deck by up to {lowered:.2f} m" if lowered > 0.05 else ""), file=sys.stderr)
    return ys, land


def junctions(cw, path, sections, items, names=()):
    """
    Where a low bridge's road on land meets another street at grade (F7 #1575): metres along at which a drivable
    streets.json item off its bridged ranges (not one of the carriageway's own OSM ways, nor a way of the street it is
    routed along, `names`: W Flagler's other ways, a twin's) crosses its centreline, or ends
    within its half width of it. MI3 lays that street at y 0, so the road must come down to it there, as at an open end,
    or its embankment would stand across the street as a wall.
    """
    import numpy as np

    own = set(cw.get("osmWays") or [])
    P = np.array([(x, z) for x, z, _ in path])
    S = np.array([s for *_, s in path])
    half = cw["widthM"] / 2
    lo, hi = P.min(0) - half - 2, P.max(0) + half + 2
    on_land = lambda v: any(a - 0.01 <= v <= b + 0.01 and k == "land" for a, b, k in sections)
    out = []
    for it in items:
        if it["class"] not in DRIVABLE or it["osm"] in own or it.get("name") in names:
            continue
        pts = np.array(it["points"], dtype=float)
        if (pts.max(0) < lo).any() or (pts.min(0) > hi).any():
            continue
        cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
        bridged = it.get("bridgeAt") or ([[0.0, 1.0]] if it.get("bridge") else [])
        off_bridge = lambda f: not any(a - 1e-6 <= f <= b + 1e-6 for a, b in bridged)
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            for k in range(len(P) - 1):
                c, d = P[k], P[k + 1]
                r, q = b - a, d - c
                den = r[0] * q[1] - r[1] * q[0]
                if abs(den) < 1e-9:
                    continue
                t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den
                u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
                if 0 <= t <= 1 and 0 <= u <= 1:
                    sj = float(S[k] + (S[k + 1] - S[k]) * u)
                    if off_bridge((cum[i] + (cum[i + 1] - cum[i]) * t) / cum[-1]) and on_land(sj):
                        out.append((sj, it["id"], it.get("name")))
        for f, e in ((0.0, pts[0]), (1.0, pts[-1])):
            V = P[1:] - P[:-1]
            L2 = np.maximum((V * V).sum(1), 1e-12)
            tt = np.clip(((e - P[:-1]) * V).sum(1) / L2, 0, 1)
            Q = P[:-1] + V * tt[:, None]
            dist = np.hypot(*(Q - e).T)
            k = int(dist.argmin())
            sj = float(S[k] + (S[k + 1] - S[k]) * tt[k])
            if dist[k] <= half and off_bridge(f) and on_land(sj):
                out.append((sj, it["id"], it.get("name")))
    # One junction a street: a street's crossings within a deck's width of each other are one (another street's stay).
    out.sort()
    merged = []
    for v, sid, name in out:
        if any(sid == m[1] or (name and name == m[2]) for m in merged if v - m[0] < cw["widthM"]):
            continue
        merged.append((v, sid, name))
    return [(round(v, 1), sid, name) for v, sid, name in merged]


MIN_WATER_CLEAR = 0.5       # m a low bridge's soffit keeps over the water at mid-span before a street junction gives way
DROP_GAIN = 0.02            # ...and only while letting a junction go raises the deck by more than this
ON_STREET = 0.5             # crossings.ts ON_STREET: a road on land this high over the street stands on an embankment
NO_FILL_ROOM = 0.5          # m past a dropped junction's street edges its embankment also stops


def water_clear(c, cw, path, ys, coast):
    """
    The least clearance (m) a carriageway's soffit keeps over the water along the middle half of each bridge section
    over water (its middle not on land), or None if it has none (NW 14th Street over I-95, the Alton Road flyover).
    """
    depth = GIRDER_DEPTH[span_of(c)["girder"]]
    S = [p[2] for p in path]
    out = None
    for a, b, k in cw["sections"]:
        if k != "bridge":
            continue
        m = (a + b) / 2
        i = min(range(len(S)), key=lambda j: abs(S[j] - m))
        if coast.inside(path[i][0], path[i][1]):
            continue
        q = (b - a) / 4
        lo = min(interp(list(zip(S, ys)), a + q + (b - a) / 2 * f / 8) for f in range(9)) - depth - SEA_Y
        out = lo if out is None else min(out, lo)
    return out


def settle(c, cw, path, land, ends, js, coast, joined):
    """
    A low bridge's road through its street junctions (F7 #1575): each held on the street (design's pins), but while the
    deck's soffit is then within MIN_WATER_CLEAR of the water at mid-span, the junction nearest a bridge gives way (the
    street meets the road as a T on its ramp: no_fill keeps the embankment off it) as long as that raises the deck by
    DROP_GAIN. MI3's streets are flat at y 0, a metre under the real ones, until the ground field lands (#1571), so a
    junction a few metres from a canal can't be at street level with the deck over the water. Returns (ys, kept).
    """
    bridges = [(a, b) for a, b, k in cw["sections"] if k == "bridge"]
    near = lambda v: min((max(a - v, v - b, 0.0) for a, b in bridges), default=math.inf)
    kept = sorted({v for v, _, _ in js})

    def run(vs):
        ys0, _ = road_heights(cw, path, cw["sections"], coast, joined, vs)
        ys = design(c, cw, path, ys0, land, ends, vs)
        return ys, water_clear(c, cw, path, ys, coast)

    ys, clear = run(kept)
    while kept and clear is not None and clear < MIN_WATER_CLEAR:
        v = min(kept, key=near)
        trial = [u for u in kept if u != v]
        ys2, clear2 = run(trial)
        if clear2 - clear <= DROP_GAIN:
            break
        print(f"  {cw['id']}: its junction at {v:.0f} m gives way (soffit over the water {clear:.2f} -> {clear2:.2f} m)", file=sys.stderr)
        kept, ys, clear = trial, ys2, clear2
    if clear is not None:
        print(f"  {cw['id']}: soffit over the water at mid-span {clear:.2f} m", file=sys.stderr)
    return ys, kept


def keep_junctions(cw, js, kept):
    """Record a low bridge's junctions: `junctions` (held on the street, metres along) and `junctionsDropped` ([s, street id])."""
    held = sorted({round(v, 1) for v, _, _ in js if v in kept})
    # Crossings of different streets at one spot (a slip and its street) are one junction.
    cw["junctions"] = [v for i, v in enumerate(held) if i == 0 or v - held[i - 1] > 1.0] if held else []
    if not cw["junctions"]:
        del cw["junctions"]
    dropped = [[round(v, 1), sid] for v, sid, _ in js if v not in kept]
    if dropped:
        cw["junctionsDropped"] = dropped


def no_fill(cw, path, ys, streets):
    """
    Stretches [[s0, s1]] of a low bridge's road on land where it crosses the street of a junction that gave way
    (settle): no embankment (crossings.ts crossingBoxes) stands there, so no wall stands across that street. Where the
    deck's cross-section, half its width either side of the centreline, comes within the street's half width and
    NO_FILL_ROOM of the street's line, and the road there is up off the street (ON_STREET).
    """
    import numpy as np

    if not streets:
        return []
    nrm = normals(path)
    S = np.array([p[2] for p in path])
    Y = np.array(ys)
    half = cw["widthM"] / 2
    hits = []
    for it in streets:
        P = np.array(it["points"], dtype=float)
        A, B = P[:-1], P[1:]
        V = B - A
        L2 = np.maximum((V * V).sum(1), 1e-12)
        reach = it["widthM"] / 2 + NO_FILL_ROOM
        for s in np.arange(S[0], S[-1], 0.25):
            i = max(0, min(len(S) - 2, int(np.searchsorted(S, s, side="right")) - 1))
            t = (s - S[i]) / max(S[i + 1] - S[i], 1e-9)
            x = path[i][0] + (path[i + 1][0] - path[i][0]) * t
            z = path[i][1] + (path[i + 1][1] - path[i][1]) * t
            nx, nz = nrm[i]
            near = False
            for o in np.linspace(-half, half, 9):
                q = np.array([x + nx * o, z + nz * o])
                tt = np.clip(((q - A) * V).sum(1) / L2, 0, 1)
                if float(np.hypot(*(A + V * tt[:, None] - q).T).min()) <= reach:
                    near = True
                    break
            if near:
                hits.append(float(s))
    runs = []
    for s in sorted(hits):
        if runs and s - runs[-1][1] <= 0.3:
            runs[-1][1] = s
        else:
            runs.append([s, s])
    out = []
    for a, b in runs:
        lo, hi = max(S[0], a - 0.25), min(S[-1], b + 0.25)
        top = max(float(np.interp(v, S, Y)) for v in np.linspace(lo, hi, 9))
        if top > ON_STREET:
            out.append([round(lo, 2), round(hi, 2)])
    return out


def one_deck(baked, staged):
    """
    A low bridge built as one deck split at its median (the manifest's `oneDeck`, F7 #1575: SW 2nd Avenue's and NW 7th
    Avenue's) keeps its halves level with each other: where the two carriageways run side by side (within their half
    widths and TWIN_REACH), each takes the lower of the two heights (the lower one is where a ramp or a junction holds
    it, which the other must meet: never raised over a street), then the design pass smooths the result, twice. Each
    half is designed alone otherwise, so its own junctions could leave a step of a metre along the median.
    """
    import numpy as np

    lands = {cw["id"]: land for _, cw, _, _, land in staged}
    by = {}
    for k, (c, cw, path, ys) in enumerate(baked):
        if c.get("oneDeck"):
            by.setdefault(c["id"], []).append(k)
    for ks in by.values():
        if len(ks) != 2:
            raise SystemExit(f"oneDeck wants two carriageways, not {len(ks)}")
        for _ in range(4):
            lowest = {}
            for a, b in (ks, ks[::-1]):
                c, cw, path, ys = baked[a]
                _, ow, opath, oys = baked[b]
                P = np.array([(x, z) for x, z, _ in opath])
                Y = np.array(oys)
                V = P[1:] - P[:-1]
                L2 = np.maximum((V * V).sum(1), 1e-12)
                reach = (cw["widthM"] + ow["widthM"]) / 2 + TWIN_REACH
                out = list(ys)
                for i, (x, z, _) in enumerate(path):
                    tt = np.clip(((np.array([x, z]) - P[:-1]) * V).sum(1) / L2, 0, 1)
                    Q = P[:-1] + V * tt[:, None]
                    d = np.hypot(Q[:, 0] - x, Q[:, 1] - z)
                    j = int(d.argmin())
                    if d[j] <= reach:
                        out[i] = min(out[i], float(Y[j] + (Y[j + 1] - Y[j]) * tt[j]))
                lowest[a] = out
            for a in ks:
                c, cw, path, _ = baked[a]
                ys = design(c, cw, path, lowest[a], lands[cw["id"]], {}, cw.get("junctions", ()))
                baked[a] = (c, cw, path, ys)
        for a in ks:
            c, cw, path, ys = baked[a]
            cw["road"] = road_runs(cw, path, ys)
        (_, ca, pa, ya), (_, cb, pb, yb) = baked[ks[0]], baked[ks[1]]
        print(f"  {c['id']}: one deck, its halves held level ({ca['id']} {max(ya):.2f} m, {cb['id']} {max(yb):.2f} m at their crests)", file=sys.stderr)


def road_runs(cw, path, ys):
    """
    Where the road isn't its measured height: runs of [s, game y], each with a measured station either side. Stations
    within RUN_JOIN of a changed one go in too, so a run is one designed curve, not a patchwork with the measurement.
    """
    prof = [(s, h) for s, h, *_ in cw["profile"]]
    measured = [game_y(interp(prof, p[2])) for p in path]
    off = [abs(y - m) > RUN_TOL for y, m in zip(ys, measured)]
    changed = [p[2] for p, o in zip(path, off) if o]
    inside = []
    k = 0
    for p in path:
        while k < len(changed) and changed[k] < p[2] - RUN_JOIN:
            k += 1
        inside.append(k < len(changed) and changed[k] <= p[2] + RUN_JOIN)
    runs = []
    cur = None
    for i, p in enumerate(path):
        if inside[i]:
            if cur is None:
                cur = [[p[2], ys[i]]] if i == 0 else [[path[i - 1][2], ys[i - 1]], [p[2], ys[i]]]
                runs.append(cur)
            else:
                cur.append([p[2], ys[i]])
        elif cur is not None:
            cur.append([p[2], ys[i]])
            cur = None
    return [thin([[round(s, 2), round(y, 3)] for s, y in r]) for r in runs]


def thin(run, tol=RUN_TOL / 2):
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


# ---------------------------------------------------------------- twins, joints and the design profile

def normals(path):
    """Each station's right-hand normal in plan (viaduct.ts viaductPose: right of travel is (-dz, dx))."""
    out = []
    n = len(path)
    for i in range(n):
        a, b = path[max(0, i - 1)], path[min(n - 1, i + 1)]
        dx, dz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dz) or 1.0
        out.append((-dz / L, dx / L))
    return out


def shifted(path, nrm, shift):
    return [(x + nx * d, z + nz * d, s) for (x, z, s), (nx, nz), d in zip(path, nrm, shift)]


def joints(entries):
    """{(carriageway id, end): (other id, other end)} for ends that meet another carriageway's end (one road)."""
    ends = []
    for _, cw, path in entries:
        for e, p in ((0, path[0]), (1, path[-1])):
            ends.append((cw["id"], e, p))
    out = {}
    for a in ends:
        for b in ends:
            if a[0] != b[0] and math.hypot(a[2][0] - b[2][0], a[2][1] - b[2][1]) < JOINT:
                out[(a[0], a[1])] = (b[0], b[1])
    return out


def twin_shifts(entries, joined, fixed=None):
    """
    Per carriageway, its sideways shift (m, right of travel) at each station: where two carriageways run closer than
    their half widths (OSM draws a twin's centreline where its lanes are, not where its barriers stand, and the barrier
    lines the LiDAR gives the width from are the whole deck), each moves half the shortfall away from the other, so the
    two decks meet barrier to barrier on the divider between them instead of overlapping, the shift tapering on and off at
    1 m per TAPER m. Decks TWIN_DY apart in height pass over each other and stay; a joint (two carriageways end to end)
    isn't a twin.

    `fixed` ({index: shift} for some entries) holds those where they are: the others take the whole shortfall against them
    (F7 #1575: the low bridges are fitted round MI4's carriageways, which keep their baked places), and only from decks
    running within TWIN_HEADING of their own: one crossing it (NW 14th St over I-95) passes, it isn't a twin.
    """
    import numpy as np

    fixed = fixed or {}
    base = [np.array([(x, z) for x, z, _ in path]) for _, _, path in entries]
    ss = [np.array([s for _, _, s in path]) for _, _, path in entries]
    nrm = [np.array(normals(path)) for _, _, path in entries]
    hs = [np.array([game_y(interp([(s, h) for s, h, *_ in cw["profile"]], p[2])) for p in path]) for _, cw, path in entries]
    shift = [np.array(fixed[k], dtype=float) if k in fixed else np.zeros(len(p)) for k, p in enumerate(base)]
    for _ in range(16):
        cur = [p + n * d[:, None] for p, n, d in zip(base, nrm, shift)]
        worst = 0.0
        for a, (_, ca, _) in enumerate(entries):
            if a in fixed:
                continue
            qa, sa = cur[a], ss[a]
            want = np.zeros(len(qa))
            for b, (_, cb, _) in enumerate(entries):
                if a == b:
                    continue
                need = (ca["widthM"] + cb["widthM"]) / 2 + MEDIAN_GAP
                qb = cur[b]
                lo, hi = qb.min(0) - need, qb.max(0) + need
                if (qa.max(0) < lo).any() or (qa.min(0) > hi).any():
                    continue
                P, R = qb[:-1], qb[1:]
                V = R - P
                L2 = np.maximum((V * V).sum(1), 1e-12)
                skip = np.zeros(len(qa), bool)
                for e in (0, 1):
                    other = joined.get((ca["id"], e))
                    if other and other[0] == cb["id"]:
                        skip |= np.abs(sa - (sa[0] if e == 0 else sa[-1])) < 40
                for i in np.nonzero(~skip)[0]:
                    x = qa[i]
                    t = np.clip(((x - P) * V).sum(1) / L2, 0, 1)
                    Q = P + V * t[:, None]
                    d = np.hypot(*(x - Q).T)
                    k = int(d.argmin())
                    if d[k] >= need:
                        continue
                    hb = hs[b][k] + (hs[b][k + 1] - hs[b][k]) * t[k]
                    if abs(hs[a][i] - hb) >= TWIN_DY:
                        continue
                    if fixed:
                        # A low bridge crossing another road (NW 14th St over I-95) isn't its twin: twins run alongside.
                        ia = min(i, len(qa) - 2)
                        ua = qa[ia + 1] - qa[ia]
                        if abs(float((ua * V[k]).sum())) < TWIN_HEADING * math.sqrt(float((ua * ua).sum()) * float(L2[k])):
                            continue
                    side = float(((Q[k] - x) * nrm[a][i]).sum())
                    push = (need - d[k]) / (1 if b in fixed else 2) * (-1 if side > 0 else 1)
                    worst = max(worst, need - d[k])
                    if abs(push) > abs(want[i]):
                        want[i] = push
            # Taper: each station takes the largest push any station asks for, less 1 m per TAPER m between them.
            for sign in (1, -1):
                idx = np.nonzero(want * sign > 0)[0]
                if len(idx):
                    cone = np.abs(want[idx])[None, :] - np.abs(sa[:, None] - sa[idx][None, :]) / TAPER
                    bump = np.maximum(cone.max(1), 0)
                    # The taper's corners rounded: a 24 m moving average (the next round makes up what it shaves).
                    shift[a] += sign * np.array([bump[np.abs(sa - s) <= 12].mean() for s in sa])
        if worst < 0.03:
            break
    return [[float(v) for v in d] for d in shift]


def shift_runs(path, shift):
    """The shift as [[s, m]], thinned (the runtime interpolates it; 0 where it is left out at both ends)."""
    if max(abs(d) for d in shift) < 0.005:
        return []
    pts = [[round(p[2], 2), round(d, 3)] for p, d in zip(path, shift)]
    # Trim the zero ends, keeping one zero station before and after.
    i0 = next(i for i, (_, d) in enumerate(pts) if abs(d) >= 0.005)
    i1 = len(pts) - 1 - next(i for i, (_, d) in enumerate(reversed(pts)) if abs(d) >= 0.005)
    return thin(pts[max(0, i0 - 1): i1 + 2], tol=0.01)


def k_of(crossing):
    """The crossing's vertical-curve K: city speed for the drawbridges, the Venetian, Brickell Key and every low bridge
    (F7 #1575: the river's and the canals' street bridges), highway speed for the rest."""
    city = crossing["kind"] in CITY or crossing["id"] in CITY_IDS or crossing.get("deckProfile") == "low"
    return K_CITY if city else K_FAST


def code_at(cw, s):
    prof = cw["profile"]
    lo, hi = 0, len(prof) - 1
    while hi - lo > 1:
        mid = (lo + hi) >> 1
        if prof[mid][0] <= s:
            lo = mid
        else:
            hi = mid
    a, b = prof[lo], prof[hi]
    return a[2] if abs(a[0] - s) <= abs(b[0] - s) else b[2]


def design(crossing, cw, path, ys, land, ends, pins=()):
    """
    The road's profile as a highway engineer would lay it through the heights: the least change (deck samples weighed
    most, the street and joined ends held) after which the slope changes by no more than 1 % per K m anywhere (vertical
    curves: no sudden dip or hump between two decks, no kink where a ramp meets the street) and no road on land dips
    under the street. `ends` holds the height each joined end must meet. `pins` (metres along: a low bridge's street
    junctions, F7 #1575) are held on the street like an open end: the station nearest each, and the other one either
    side of it unless the junction is within half a metre of a station, so the road is at street level across it.
    Solved by ADMM on the second differences.
    """
    import numpy as np

    n = len(ys)
    if n < 3:
        return ys
    s = np.array([p[2] for p in path])
    y = np.array(ys, dtype=float)
    w = np.empty(n)
    for i in range(n):
        code = code_at(cw, s[i])
        w[i] = 1.0 if code in ("D", "A") else 0.3 if code in ("E", "L") else 0.1
    # On the street: a station on land laid on it, or an open end brought down to it.
    street = np.array([(land[i] or i in (0, n - 1)) and ys[i] <= STREET_LIFT + 1e-3 for i in range(n)])
    for sj in pins:
        k = int(np.argmin(np.abs(s - sj)))
        held = [k]
        if abs(s[k] - sj) > 0.5:
            held.append(k + 1 if sj > s[k] else k - 1)
        for i in held:
            if 0 <= i < n:
                y[i] = STREET_LIFT
                street[i] = True
    w[street] = 1e4
    for e, h in ends.items():
        i = 0 if e == 0 else n - 1
        y[i] = h
        w[i] = 1e4
    # Curvature rows: 2[(h3-h2)/d2 - (h2-h1)/d1]/(d1+d2), as a fraction per metre; the bound is 1 % per K m, K_CITY
    # within STREET_REACH of the street (a junction's approach is driven slowly), and the slope never past MAX_GRADE.
    d1 = s[1:-1] - s[:-2]
    d2 = s[2:] - s[1:-1]
    m = n - 2
    D = np.zeros((m, n))
    r = np.arange(m)
    D[r, r] = 2 / (d1 * (d1 + d2))
    D[r, r + 1] = -2 / (d1 * d2)
    D[r, r + 2] = 2 / (d2 * (d1 + d2))
    on_street = s[street]
    near = np.array([on_street.size > 0 and np.min(np.abs(on_street - v)) <= STREET_REACH for v in s[1:-1]])
    kc, ks = k_of(crossing)
    crest = np.where(near, 0.01 / K_CITY[0], 0.01 / kc)
    sag = np.where(near, 0.01 / K_CITY[1], 0.01 / ks)
    scale = 16.0  # rows in metres of second difference over a 4 m station
    D *= scale
    cl, ch = -crest * scale, sag * scale
    c = np.maximum(-cl, ch)
    G = np.zeros((n - 1, n))
    q = np.arange(n - 1)
    dd = s[1:] - s[:-1]
    G[q, q] = -4.0 / dd
    G[q, q + 1] = 4.0 / dd
    g = MAX_GRADE * 4.0
    lo = np.where(np.array(land), STREET_LIFT, -np.inf)
    rho = RHO
    Ainv = np.linalg.inv(np.diag(w) + rho * (D.T @ D) + rho * (G.T @ G) + rho * np.eye(n))

    def solve(b):
        return Ainv @ b

    h = y.copy()
    z1, u1 = np.clip(D @ h, cl, ch), np.zeros(m)
    z2, u2 = np.maximum(h, lo), np.zeros(n)
    z3, u3 = np.clip(G @ h, -g, g), np.zeros(n - 1)
    for it in range(ITERS):
        h = solve(w * y + rho * (D.T @ (z1 - u1)) + rho * (G.T @ (z3 - u3)) + rho * (z2 - u2))
        Dh = D @ h
        z1 = np.clip(Dh + u1, cl, ch)
        u1 += Dh - z1
        z2 = np.maximum(h + u2, lo)
        u2 += h - z2
        Gh = G @ h
        z3 = np.clip(Gh + u3, -g, g)
        u3 += Gh - z3
        if it % 50 == 49 and np.max(np.abs(Dh - z1) / c) < 0.01 and np.max(np.abs(h - z2)) < 1e-3 and np.max(np.abs(Gh - z3)) < g * 0.01:
            break
    Dh = D @ h
    over = float(max(np.max(Dh / ch), np.max(Dh / cl)))
    moved = np.abs(h - np.array(ys))
    deck = np.array([code_at(cw, v) in ("D", "A") for v in s])
    print(f"  {cw['id']}: design pass ({it + 1} its, curvature {over:.2f}x the limit), moved up to {moved.max():.2f} m"
          f" (decks {moved[deck].max() if deck.any() else 0:.2f} m)", file=sys.stderr)
    return [float(v) for v in h]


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


PIER_COLUMN_GAP = 7.0       # crossings.ts PIER.gap: m between a pier's columns across the deck
PIER_REACH = 1.6            # m from a column's centre its footprint (PIER 1.6 x 1.8) and a little room reach
PIER_HEADROOM = 0.5         # m a road under a deck's soffit needs over it before a column may stand beside it


def pier_columns(width):
    """crossings.ts pierColumns: the columns' offsets across a deck `width` m wide."""
    n = max(1, round((width - 2) / PIER_COLUMN_GAP))
    return [0.0] if n == 1 else [-(n - 1) * PIER_COLUMN_GAP / 2 + k * PIER_COLUMN_GAP for k in range(n)]


def street_strips(cw, items, names):
    """
    MI3's drivable street strips near a low bridge (F7 #1575) as roads for pier_clear: (P, half width, y 0) per item,
    the carriageway's own OSM ways and the street it is routed along (`names`) left out (they're under its own deck).
    """
    import numpy as np

    own = set(cw.get("osmWays") or [])
    xs = [p[0] for p in cw["points"]]
    zs = [p[1] for p in cw["points"]]
    lo, hi = np.array([min(xs), min(zs)]) - 40, np.array([max(xs), max(zs)]) + 40
    out = []
    for it in items:
        if it["class"] not in DRIVABLE or it["osm"] in own or it.get("name") in names:
            continue
        P = np.array(it["points"], dtype=float)
        if (P.max(0) < lo).any() or (P.min(0) > hi).any():
            continue
        out.append((P, it["widthM"] / 2))
    return out


def pier_clear(baked, low, streets=None):
    """
    Per carriageway, the stretches [[s0, s1]] of its bridge sections where no pier may stand (F7 #1575): a pier's column
    there would stand in a low bridge's road (I-95's piers over W Flagler, SW 1st Street and NW 14th Street), or one of
    a low bridge's own in another carriageway's road or in one of MI3's streets under it (`streets`: per low bridge's
    index, street_strips). Only pairs with a low bridge in them: MI4's carriageways keep the piers they had among
    themselves and over MI3's streets. The runtime (crossings.ts piersOf) moves a pier out to the nearer end.
    """
    import numpy as np

    geo = []
    for c, cw, path, ys in baked:
        P = np.array([(x, z) for x, z, _ in path])
        geo.append((cw, P, np.array([s for *_, s in path]), np.array(ys), cw["widthM"] / 2, GIRDER_DEPTH[span_of(c)["girder"]]))
    out = {}
    for bi, (cb, Pb, Sb, Yb, hb, depth) in enumerate(geo):
        bridges = [(a, b) for a, b, k in cb["sections"] if k == "bridge"]
        if not bridges:
            continue
        bad = []
        for a, b in bridges:
            for s in np.arange(a, b, 0.5):
                i = max(0, min(len(Sb) - 2, int(np.searchsorted(Sb, s, side="right")) - 1))
                t = (s - Sb[i]) / max(Sb[i + 1] - Sb[i], 1e-9)
                x, z = Pb[i] + (Pb[i + 1] - Pb[i]) * t
                y = Yb[i] + (Yb[i + 1] - Yb[i]) * t
                u = (Pb[i + 1] - Pb[i]) / max(float(np.hypot(*(Pb[i + 1] - Pb[i]))), 1e-9)
                cols = [(x - u[1] * o, z + u[0] * o) for o in pier_columns(cb["widthM"])]
                for ai, (ca, Pa, _, Ya, ha, _) in enumerate(geo):
                    if ai == bi or (ai not in low and bi not in low):
                        continue
                    for cx, cz in cols:
                        A, B = Pa[:-1], Pa[1:]
                        V = B - A
                        L2 = np.maximum((V * V).sum(1), 1e-12)
                        tt = np.clip(((np.array([cx, cz]) - A) * V).sum(1) / L2, 0, 1)
                        Q = A + V * tt[:, None]
                        d = np.hypot(Q[:, 0] - cx, Q[:, 1] - cz)
                        k = int(d.argmin())
                        if d[k] >= ha + PIER_REACH:
                            continue
                        if Ya[k] + (Ya[k + 1] - Ya[k]) * tt[k] < y - depth + PIER_HEADROOM:
                            bad.append(float(s))
                for Pa, ha in (streets or {}).get(bi, ()):
                    for cx, cz in cols:
                        A, B = Pa[:-1], Pa[1:]
                        V = B - A
                        L2 = np.maximum((V * V).sum(1), 1e-12)
                        tt = np.clip(((np.array([cx, cz]) - A) * V).sum(1) / L2, 0, 1)
                        Q = A + V * tt[:, None]
                        if float(np.hypot(Q[:, 0] - cx, Q[:, 1] - cz).min()) < ha + PIER_REACH and y - depth > PIER_HEADROOM:
                            bad.append(float(s))
        if bad:
            runs = []
            for s in sorted(bad):
                if runs and s - runs[-1][1] <= 1.0:
                    runs[-1][1] = s
                else:
                    runs.append([s, s])
            out[cb["id"]] = [[round(a - PIER_REACH, 1), round(b + PIER_REACH, 1)] for a, b in runs]
    return out


def span_of(crossing):
    """crossings.ts spanOf: a named span if the crossing has one, else its default."""
    spans = crossing.get("spans") or {}
    named = next((v for k, v in spans.items() if k != "default"), None)
    return named or spans.get("default") or {"spanM": 30, "spanSource": "estimate", "girder": "beams"}


# ---------------------------------------------------------------- main

RUNTIME_DROP = ("controls", "osmWays", "widthSource", "deckOffsetM", "deckSamples", "junctions", "junctionsDropped")


def main() -> int:
    coast = Coast(coast_rings())
    doc = frame.load_placed(CROSSINGS)        # packet-local on disk (#1644); baked and shipped in world metres
    # Lanes from the manifest (assets/miami/water/bridges.json's published counts): a carriageway's own, and runs
    # [[s0, s1, lanes]] where a bridge carries more (the MacArthur's widened west bridge).
    manifest = json.loads(MANIFEST.read_text("utf-8"))["crossings"]
    plan = {cw["id"]: cw for c in manifest for cw in c["carriageways"]}
    # (And a one-deck bridge's flag, F7 #1575: crossings.py copies it too, but the LiDAR pass needn't rerun for it.)
    one = {c["id"] for c in manifest if c.get("oneDeck")}
    for c in doc["crossings"]:
        c.pop("oneDeck", None)
        if c["id"] in one:
            c["oneDeck"] = True
        for cw in c["carriageways"]:
            mf = plan.get(cw["id"], {})
            cw["lanes"] = mf.get("lanes", cw["lanes"])
            cw.pop("laneRuns", None)
            if mf.get("laneRuns"):
                cw["laneRuns"] = mf["laneRuns"]
    entries = [(c, cw, resample(cw["points"])) for c in doc["crossings"] for cw in c["carriageways"]]
    joined = joints(entries)
    # MI4's carriageways first, among themselves (as #1570 baked them), then the low bridges (F7 #1575) round them.
    low = [k for k, (c, cw, _) in enumerate(entries) if cw.get("deckProfile", c.get("deckProfile")) == "low"]
    old = [k for k in range(len(entries)) if k not in low]
    first = twin_shifts([entries[k] for k in old], joined)
    shifts = twin_shifts(entries, joined, fixed={k: first[i] for i, k in enumerate(old)}) if low else first
    heights = {}
    staged = []
    found = {}
    items = frame.load_placed(STREETS)["items"] if low else []        # packet-local on disk (#1644)
    for k, ((c, cw, path0), shift) in enumerate(zip(entries, shifts)):
        path = shifted(path0, normals(path0), shift)
        cw["shift"] = shift_runs(path0, shift)
        cw["sections"] = sections_of(cw, path, coast)
        cw.pop("junctions", None)
        cw.pop("junctionsDropped", None)
        cw.pop("noFill", None)
        js = []
        if k in low:
            js = junctions(cw, path, cw["sections"], items, set(plan.get(cw["id"], {}).get("names", [])))
            if js:
                print(f"  {cw['id']}: junctions " + ", ".join(f"{v:.0f} {n or sid[:8]}" for v, sid, n in js), file=sys.stderr)
        ys, land = road_heights(cw, path, cw["sections"], coast, joined, [v for v, _, _ in js])
        heights[cw["id"]] = ys
        staged.append((c, cw, path, ys, land))
        found[cw["id"]] = js
    baked = []
    for c, cw, path, ys, land in staged:
        # A joined end meets its neighbour's at the height of whichever is a measured deck there (the higher if both).
        ends = {}
        for e in (0, 1):
            other = joined.get((cw["id"], e))
            if not other:
                continue
            mine = ys[0] if e == 0 else ys[-1]
            theirs = heights[other[0]][0 if other[1] == 0 else -1]
            ocw = next(x for _, x, _ in entries if x["id"] == other[0])
            deck_me = code_at(cw, path[0][2] if e == 0 else path[-1][2]) in ("D", "A")
            deck_them = code_at(ocw, 0.0 if other[1] == 0 else ocw["profile"][-1][0]) in ("D", "A")
            ends[e] = mine if deck_me and not deck_them else theirs if deck_them and not deck_me else max(mine, theirs)
        js = found[cw["id"]]
        if js:
            ys, kept = settle(c, cw, path, land, ends, js, coast, joined)
            keep_junctions(cw, js, kept)
        else:
            ys = design(c, cw, path, ys, land, ends)
        cw["road"] = road_runs(cw, path, ys)
        baked.append((c, cw, path, ys))
        kinds = {}
        for a, b, k in cw["sections"]:
            kinds[k] = kinds.get(k, 0) + b - a
        shift = max((abs(d) for _, d in cw["shift"]), default=0.0)
        print(f"{cw['id']:20s} " + "  ".join(f"{k} {v:6.0f} m" for k, v in kinds.items()) + f"  eased runs {len(cw['road'])}  twin shift {shift:.2f} m", file=sys.stderr)
    one_deck(baked, staged)
    by_id = {it["id"]: it for it in items}
    for c, cw, path, ys in baked:
        nf = no_fill(cw, path, ys, [by_id[sid] for _, sid in cw.get("junctionsDropped", ())])
        if nf:
            cw["noFill"] = nf
            print(f"  {cw['id']}: no embankment across the streets of its dropped junctions at {nf}", file=sys.stderr)
    lands = landings(baked, coast)
    low_baked = {i for i, (c, cw, _, _) in enumerate(baked) if cw.get("deckProfile", c.get("deckProfile")) == "low"}
    strips = {i: street_strips(baked[i][1], items, set(plan.get(baked[i][1]["id"], {}).get("names", []))) for i in low_baked}
    clear = pier_clear(baked, low_baked, strips)
    for c, cw, _, _ in baked:
        cw.pop("pierClear", None)
        if cw["id"] in clear:
            cw["pierClear"] = clear[cw["id"]]
            print(f"  {cw['id']}: no pier over another's road at {clear[cw['id']]}", file=sys.stderr)
    doc["meta"]["baked"] = "sections, road and the coast's landings by tools/miami/py/crossings_bake.py against coast-data.ts"
    CROSSINGS.write_text(json.dumps(frame.unplace(json.loads(json.dumps(doc)), CROSSINGS), separators=(",", ":")) + "\n", "utf-8")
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
    # Every bridged street and the deck that carries it, against the decks as just baked (F7 #1575).
    import deck_links

    deck_links.write()
    return 0


if __name__ == "__main__":
    sys.exit(main())
