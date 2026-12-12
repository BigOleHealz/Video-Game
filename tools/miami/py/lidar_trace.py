"""#1337 (D2c): building footprints traced from the NOAA 2021 LiDAR where OpenStreetMap has none, on the islands inside
the Miami sea.

Every roof the 2021 LiDAR sees on an island in `MIAMI_SEA` that no shipped footprint covers gets a simplified outline
traced from the class-6 (building) returns, with its measured height, appended to `assets/miami/buildings.json` as a
`footprintSource: 'lidar-trace'` record (`osm: null`, id `ot-lt-<island>-<n>`). The LiDAR is CC0 (NOAA OCM dataset
10338, InPort 76028); no county value is read to make a trace (the county footprints are only counted in the register).

Method (README "LiDAR-traced footprints"; every constant is below):
    1. Land: each island's in-sea outline from `assets/miami/islands.json` (#1336; `seaParts` of a partial island).
    2. Raster: class-6 returns at least MIN_ABOVE_GROUND_M over the class-2 ground (a GROUND_CELL_M median grid, gaps
       filled from neighbours) mark 1 m cells; a 3x3 closing fills single-cell gaps (dark roofs, glass).
    3. Cells covered by a shipped footprint (OSM, hand fixes, buildings-beyond.json; moved by the LiDAR SHIFT and
       buffered FOOTPRINT_BUFFER_M) are removed; a 3x3 opening drops what is left in strips under 3 m wide (eaves,
       walls, the rim of a footprint OSM draws a little small).
    4. 4-connected components of at least MIN_AREA_M2 whose point-on-surface islands.py tags with the island and whose
       centroid lies inside the Miami sea, with at least MIN_LAND_SHARE on the island's land (ships at berths are not
       buildings), are kept.
    5. Levels (#1337 review): the component's returns are rasterised again at 1 m in its dominant orientation's
       frame (the angle mod 90° most of its free outline length lies within SQUARE_DEG of; edges beside a shipped
       footprint follow its cut and do not count), each cell's roof height (median, gaps filled, 3x3 median) is
       taken, and cells are joined where neighbours differ by under CELL_STEP_M: a wall between decks cuts them.
       Pieces under MIN_LEVEL_M2 (stair and lift housings, plant rooms) join their neighbour; neighbours whose
       median heights differ by under STEP_M join. Each level is its own trace, with its own height.
    6. Outline of a level (shape_level): its oriented rectangle where it is small (RECT_M2) or fills RECT_FILL of
       it; else its cell edges, grown GROW cells into the roof under the shipped footprints' buffer and into the
       higher levels, simplified rectilinear (rectilinear(): jogs under JOG_M go, shortest first, a step becoming
       one wall at its length-weighted level, so every corner stays 90°); where a free wall of OBLIQUE_WALL_M runs
       off the axes (curved or diagonal buildings) it is the Douglas-Peucker outline instead, flagged
       `traceShape: 'oblique'`. A level that comes out oblique is tried again in its own orientation. Every outline
       is set in by EDGE_INSET_M (a cell any return falls in reaches half a cell past the wall on average) and stays
       within RECT_MOVE_M of its cells.
    7. AC6: a level whose own traced cells overlap shipped footprints by more than MAX_OSM_OVERLAP of their area is
       dropped (against_shipped); the rest are cut by the shipped footprints, the higher levels and the traces
       before them (clip_to_free), so no trace overlaps another footprint and the walls they share coincide; pieces
       under MIN_AREA_M2 or under MIN_WIDTH_M wide go.
    8. Height (finish): lidar.py's MI0 method, class-6 P90 inside the shipped outline (2 m in) minus the class-2
       P50 in a 3-12 m ring round the whole roof (all its levels: round an upper level the ring would land on the
       deck below), with MI0's lidarFlags and roofTopM. Traces under MIN_ROOF_M are dropped. A trace within
       EXTENDS_NEAR_M of an OSM footprint whose roof is within EXTENDS_ROOF_M of its own carries `extends: <id>`:
       the rest of a building OSM draws too small, for the island builds to merge into it.
    9. Ids by island, ordered by centroid (north to south, then west to east). Outlines are moved back by the LiDAR
       SHIFT into the OSM frame of every other footprint, at 0.01 m packet-local, the frame buildings.json holds
       (#1644). The run works on the data placed through the frame (frame.load_placed, as build.py and islands.py do:
       grid.py's cells and islands.py's tags are worked out on placed records) and writes it back packet-local
       (frame.unplace).

Coverage (AC3): per island, the share of its class-6 roof cells (step 2, before the closing, on the land buffered
islands.SNAP_M) that a shipped footprint or a trace (each buffered FOOTPRINT_BUFFER_M, as in step 3) covers. It goes in
`meta.lidarTraces.islands` with the counts; the TypeScript test holds it at COVERAGE_TARGET or more.

    cd tools/miami/py && python3 lidar_trace.py            # trace, merge into buildings.json, rewrite the register block
    python3 lidar_trace.py --check                         # re-trace from the cached tiles; fails on any difference
    python3 lidar_trace.py --plot DIR                      # also one PNG per island (OSM grey, traces orange)

Run after islands.py (it needs the `island` tags and the shipped footprints) and re-run after any step that changes the
OSM footprints (overture.py, build.py, handfix.py apply). build.py keeps the committed traces (carry()), so a rebuild
never drops them; `--check` then says whether they are still current. Tiles: lidar.py's cache (`.cache/lidar/full/`).
Deterministic: the same tiles give byte-identical output.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import Counter

import numpy as np
import shapely
import shapely.affinity
import shapely.geometry
from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree

import frame
import lidar

BUILDINGS = frame.OUT / "buildings.json"
BEYOND = frame.OUT / "buildings-beyond.json"
ISLANDS_JSON = frame.OUT / "islands.json"
REGISTER = frame.DOCS / "approximations.md"
COUNTY = frame.ROOT / "docs" / "miami-recreation" / "data" / "islands" / "island-buildings.geojson"
BEGIN = "<!-- lidar_trace.py: begin (generated by tools/miami/py/lidar_trace.py, #1337) -->"
END = "<!-- lidar_trace.py: end -->"

RES = 1.0                     # raster cell, metres
GROUND_CELL_M = 4.0           # class-2 median grid for the height filter
MIN_ABOVE_GROUND_M = 2.5      # a class-6 return counts as roof this far above the ground grid
FOOTPRINT_BUFFER_M = 1.0      # shipped footprints cover their cells and this much around
MIN_AREA_M2 = 20.0            # smallest component kept
MIN_HOLE_M2 = 50.0            # smallest courtyard kept (smaller gaps are dark roofs and parked cars on decks)
MIN_LAND_SHARE = 0.5          # share of a component's cells on the island's land
DP_M = 0.5                    # Douglas-Peucker tolerance
SQUARE_DEG = 10.0             # edges this close to the dominant orientation snap to it
CHAMFER_M = 3.0               # oblique outlines: skewed edges shorter than this in all between two snapped ones go
SQUARE_MAX_MOVE_M = 1.5       # oblique outlines: snapping is kept where it moves the outline at most this far
MIN_ROOF_M = 2.5              # roofM (MI0 method) below this: dropped
STEP_M = 2.5                  # roof levels this far apart (median heights) are separate traces
CELL_STEP_M = 1.25            # neighbouring cells this far apart are cut when splitting levels (a wall, or the cells
                              # straddling one; a pitched roof or a ramp rises less from cell to cell)
MIN_LEVEL_M2 = 100.0          # a level smaller than this (or under 3 cells wide) joins its neighbour: stair and
                              # lift housings, plant rooms, cabanas on a deck
JOG_M = 2.0                   # rectilinear edges shorter than this are jogs and go
RECT_M2 = 60.0                # levels smaller than this are their oriented rectangle
RECT_FILL = 0.85              # ... and so are those filling this share of it
RECT_MOVE_M = 2.0             # ... and every squared outline stays this close to its cells (Hausdorff; = JOG_M)
AVOID_M = 2.5                 # outline edges this close to a shipped footprint do not set the orientation
GROW = 3                      # cells a level grows into its neighbours (the 1 m buffer and 2 m into a shipped
                              # footprint, or a higher level) before it is cut by them: walls meet wall to wall
OBLIQUE_WALL_M = 12.0         # a free wall this long more than SQUARE_DEG off the axes: the outline is oblique
OBLIQUE_DP_M = 1.0            # Douglas-Peucker tolerance of an oblique outline
EDGE_INSET_M = 0.5            # half a cell: a cell any return falls in reaches past the wall by this on average
MIN_WIDTH_M = 2.0             # pieces left by clipping that are thinner than this everywhere go
EXTENDS_NEAR_M = 1.5          # a trace this close to an OSM footprint ...
EXTENDS_ROOF_M = 1.5          # ... whose roof is within this of its own continues that building (`extends`)
MAX_OSM_OVERLAP = 0.10        # a trace overlapping shipped footprints by more than this share of its area is dropped
MARGIN_M = 100.0              # raster margin around an island's land
COVERAGE_TARGET = 0.9
MASSING_ISLANDS = ("fisher-island", "terminal-island")   # AC5: the Fisher collection's islands
POST_2021_NEAR_M = 3.0        # a trace this close to a footprint built after 2021 is its demolished predecessor
# Sites that changed after the 2021 LiDAR where OSM no longer maps the 2021 buildings: a trace there would rebuild what
# is gone, so a trace with MAX_OSM_OVERLAP or more of its area on one is dropped, and the site's roof cells are left out
# of the coverage measure. Located from our own shipped data only (OSM driveways, the port table's envelope).
CHANGED_SITES = [
    {"id": "mandarin-oriental-miami", "island": "brickell-key",
     "what": "Mandarin Oriental Miami, demolished 2026-04-12 (`landmarks.json` `cleared-lot`); located by its OSM "
             "driveways (w117635474, w762768579, w1127398061) buffered 25 m",
     "streets": ["w117635474", "w762768579", "w1127398061"], "bufferM": 25.0},
    {"id": "port-terminal-g", "island": "portmiami",
     "what": "PortMiami Cruise Terminal G, under construction (`water/port.json` construction envelope, buffered by "
             "its 20 m uncertainty); the 2021 structures on the site are not in OSM any more",
     "port": "port-terminal-g"},
]
SHIFT = (0.25, 0.75)          # LiDAR (NAD83(2011)) = OSM + SHIFT, measured by lidar.py shift (README)
SOURCE = ("NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (InPort 76028, CC0 1.0): class-6 returns traced at 1 m "
          "(tools/miami/py/lidar_trace.py, #1337) where no OpenStreetMap footprint covers the roof")


# ---------------------------------------------------------------- raster helpers


def _shift(m: np.ndarray, dy: int, dx: int) -> np.ndarray:
    out = np.zeros_like(m)
    h, w = m.shape
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = m[ys, xs]
    return out


def dilate(m: np.ndarray) -> np.ndarray:
    out = m.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy or dx:
                out |= _shift(m, dy, dx)
    return out


def erode(m: np.ndarray) -> np.ndarray:
    return ~dilate(~m)


def closing(m: np.ndarray) -> np.ndarray:
    return erode(dilate(m))


def opening(m: np.ndarray) -> np.ndarray:
    return dilate(erode(m))


def ground_grid(gx, gz, gy, x0, z0, w, h):
    """Class-2 median per GROUND_CELL_M cell over the raster box, empty cells filled from their neighbours."""
    n = GROUND_CELL_M
    gw, gh = int(math.ceil(w * RES / n)) + 1, int(math.ceil(h * RES / n)) + 1
    ix = np.clip(((gx - x0) / n).astype(np.int64), 0, gw - 1)
    iz = np.clip(((gz - z0) / n).astype(np.int64), 0, gh - 1)
    cell = iz * gw + ix
    grid = np.full(gw * gh, np.nan)
    if cell.size:
        order = np.lexsort((gy, cell))
        c, y = cell[order], gy[order].astype(np.float64)
        starts = np.flatnonzero(np.r_[True, c[1:] != c[:-1]])
        ends = np.r_[starts[1:], c.size]
        grid[c[starts]] = (y[(starts + ends - 1) // 2] + y[(starts + ends) // 2]) / 2
    g = grid.reshape(gh, gw)
    for _ in range(400):
        empty = np.isnan(g)
        if not empty.any():
            break
        acc = np.zeros_like(g)
        cnt = np.zeros_like(g)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if not (dy or dx):
                    continue
                s = np.full_like(g, np.nan)
                h0, w0 = g.shape
                ys, yd = (slice(0, h0 - dy), slice(dy, h0)) if dy >= 0 else (slice(-dy, h0), slice(0, h0 + dy))
                xs, xd = (slice(0, w0 - dx), slice(dx, w0)) if dx >= 0 else (slice(-dx, w0), slice(0, w0 + dx))
                s[yd, xd] = g[ys, xs]
                ok = ~np.isnan(s)
                acc[ok] += s[ok]
                cnt[ok] += 1
        fill = empty & (cnt > 0)
        if not fill.any():
            break
        g[fill] = acc[fill] / cnt[fill]
    if np.isnan(g).any():
        g[np.isnan(g)] = np.nanmedian(g) if not np.isnan(g).all() else 0.0
    return g, gw


# ---------------------------------------------------------------- marching squares

# Corners of a marching cell (pixel centres): a top-left (8), b top-right (4), c bottom-right (2), d bottom-left (1).
_CORNER = {8: (0.0, 0.0), 4: (1.0, 0.0), 2: (1.0, 1.0), 1: (0.0, 1.0)}
# Edge midpoints, doubled to integers: T, R, B, L.
_EDGE = {"T": (1, 0), "R": (2, 1), "B": (1, 2), "L": (0, 1)}
# Which edges each case joins; saddles (5, 10) keep their foreground corners apart (4-connected foreground).
_JOIN = {8: ["TL"], 4: ["TR"], 2: ["RB"], 1: ["BL"], 7: ["TL"], 11: ["TR"], 13: ["RB"], 14: ["BL"],
         12: ["LR"], 3: ["LR"], 9: ["TB"], 6: ["TB"], 10: ["TL", "RB"], 5: ["TR", "BL"]}


def _oriented() -> dict[int, list[tuple[tuple[int, int], tuple[int, int]]]]:
    """Each case's segments, directed so the foreground lies on the left (positive cross product): outer rings come
    out with positive shoelace area, holes negative."""
    table = {}
    for case, joins in _JOIN.items():
        segs = []
        for j in joins:
            p, q = _EDGE[j[0]], _EDGE[j[1]]
            px, py = p[0] / 2, p[1] / 2
            dx, dy = (q[0] - p[0]) / 2, (q[1] - p[1]) / 2
            side = {}
            for bit, (cx, cy) in _CORNER.items():
                s = dx * (cy - py) - dy * (cx - px)
                side.setdefault(s > 0, []).append(bool(case & bit))
            # one side holds corners of one kind only (the cut-off corner, or the pair beside the line)
            left, right = side.get(True, []), side.get(False, [])
            fg_left = left[0] if left and len(set(left)) == 1 else not right[0]
            segs.append((p, q) if fg_left else (q, p))
        table[case] = segs
    return table


_TABLE = _oriented()


def contour_rings(mask: np.ndarray) -> list[list[tuple[float, float]]]:
    """Marching squares at 0.5 over a boolean mask: closed rings in pixel-centre coordinates (x = column, y = row),
    foreground on the left. Deterministic (rings start at their smallest point)."""
    m = np.pad(mask, 1).astype(np.uint8)
    case = (m[:-1, :-1] << 3) | (m[:-1, 1:] << 2) | (m[1:, 1:] << 1) | m[1:, :-1]
    nxt: dict[tuple[int, int], tuple[int, int]] = {}
    for k, segs in _TABLE.items():
        ii, jj = np.nonzero(case == k)
        for (p, q) in segs:
            for i, j in zip(ii.tolist(), jj.tolist()):
                nxt[(2 * j + p[0], 2 * i + p[1])] = (2 * j + q[0], 2 * i + q[1])
    rings = []
    for start in sorted(nxt):
        if start not in nxt:
            continue
        ring = [start]
        cur = nxt.pop(start)
        while cur != start:
            ring.append(cur)
            cur = nxt.pop(cur)
        # pixel-centre coordinates of the padded mask: subtract the pad
        rings.append([(x / 2 - 1, y / 2 - 1) for x, y in ring])
    return rings


def signed_area(ring) -> float:
    a = 0.0
    n = len(ring)
    for i in range(n):
        x0, y0 = ring[i]
        x1, y1 = ring[(i + 1) % n]
        a += x0 * y1 - x1 * y0
    return a / 2


# ---------------------------------------------------------------- outline shaping


def _line_x(p, q, y):
    (x0, y0), (x1, y1) = p, q
    if abs(y1 - y0) < 1e-9:
        return None
    return x0 + (x1 - x0) * (y - y0) / (y1 - y0)


def _line_y(p, q, x):
    (x0, y0), (x1, y1) = p, q
    if abs(x1 - x0) < 1e-9:
        return None
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0)


def square_ring(ring, theta):
    """Snaps edges within SQUARE_DEG of theta (or theta + 90°) to those axes; returns the new ring. Consecutive snapped
    edges of one axis less than 2 * DP_M apart become one edge (a ragged LiDAR edge is one wall, not a staircase), and
    a free edge shorter than CHAMFER_M between two snapped edges goes (the rounded corner a 1 m raster leaves): the
    snapped edges then meet at a right angle, or step with a jog."""
    ct, st = math.cos(theta), math.sin(theta)
    rot = [(x * ct + y * st, -x * st + y * ct) for x, y in ring]
    n = len(rot)
    tol = math.radians(SQUARE_DEG)
    edges = []                      # [kind, level, weight, start, end]
    for i in range(n):
        (x0, y0), (x1, y1) = rot[i], rot[(i + 1) % n]
        a = math.atan2(y1 - y0, x1 - x0) % math.pi
        ln = math.hypot(x1 - x0, y1 - y0)
        if min(a, math.pi - a) <= tol:
            edges.append(["h", (y0 + y1) / 2, ln, rot[i], rot[(i + 1) % n]])
        elif abs(a - math.pi / 2) <= tol:
            edges.append(["v", (x0 + x1) / 2, ln, rot[i], rot[(i + 1) % n]])
        else:
            edges.append([None, None, ln, rot[i], rot[(i + 1) % n]])

    def joinable(e, f):
        return e[0] and e[0] == f[0] and abs(e[1] - f[1]) <= 2 * DP_M

    def join(e, f):                 # f follows e
        w = e[2] + f[2]
        return [e[0], (e[1] * e[2] + f[1] * f[2]) / w if w else e[1], w, e[3], f[4]]

    changed = True
    while changed and len(edges) > 3:
        changed = False
        m = len(edges)
        for i in range(m):
            e, f = edges[i], edges[(i + 1) % m]
            if joinable(e, f):
                edges[i] = join(e, f)
                del edges[(i + 1) % m]
                changed = True
                break
            if not e[0] or f[0]:
                continue
            # a run of skewed edges, shorter than CHAMFER_M in all, between two snapped ones: a rounded corner
            run, k = 0.0, i + 1
            while k < i + m and edges[k % m][0] is None and run + edges[k % m][2] < CHAMFER_M:
                run += edges[k % m][2]
                k += 1
            if k < i + m and edges[k % m][0] and k - i - 1 < m - 3:
                for j in sorted(((i + 1 + t) % m for t in range(k - i - 1)), reverse=True):
                    del edges[j]
                changed = True
                break
    m = len(edges)
    if m < 3:
        raise ValueError("degenerate ring")
    out = []
    for i in range(m):
        kp, lp, _, pa, pb = edges[i - 1]
        kc, lc, _, ca, cb = edges[i]
        x, y = (pb[0] + ca[0]) / 2, (pb[1] + ca[1]) / 2      # the shared vertex, or the middle of a removed chamfer
        if kp and kc and kp != kc:
            out.append((lc, lp) if kp == "h" else (lp, lc))
        elif kp and kc:                  # two parallel snapped edges at different levels: a jog
            if kp == "h":
                out += [(x, lp), (x, lc)]
            else:
                out += [(lp, y), (lc, y)]
        elif kp or kc:
            k, lv, free = (kp, lp, (ca, cb)) if kp else (kc, lc, (pa, pb))
            if k == "h":
                xx = _line_x(*free, lv)
                out.append((x if xx is None or abs(xx - x) > 3 else xx, lv))
            else:
                yy = _line_y(*free, lv)
                out.append((lv, y if yy is None or abs(yy - y) > 3 else yy))
        else:
            out.append((x, y))
    return [(x * ct - y * st, x * st + y * ct) for x, y in out]


def best_angle(poly: Polygon, avoid=None) -> float:
    """The component's dominant orientation (radians, in [-pi/4, pi/4)): the angle mod 90° that the most outline
    length (of its 1 m Douglas-Peucker outline) lies within SQUARE_DEG of, refined to those edges' length²-weighted
    mean. Edges whose middle lies in `avoid` (beside a shipped footprint, where the outline follows its cut) do not
    count unless nothing else is left. Searched in 0.5° steps; ties to the smaller angle."""
    g = poly.simplify(1.0, preserve_topology=True)
    ring = list((g if g.geom_type == "Polygon" else poly).exterior.coords)[:-1]
    edges, cut = [], []
    for i in range(len(ring)):
        (x0, y0), (x1, y1) = ring[i], ring[(i + 1) % len(ring)]
        ln = math.hypot(x1 - x0, y1 - y0)
        if ln > 0:
            e = (math.degrees(math.atan2(y1 - y0, x1 - x0)) % 90.0, ln)
            if avoid is not None and avoid.contains(shapely.Point((x0 + x1) / 2, (y0 + y1) / 2)):
                cut.append(e)
            else:
                edges.append(e)
    if sum(l for _, l in edges) < 0.25 * sum(l for _, l in edges + cut):
        edges += cut
    if not edges:
        return 0.0

    def near(a, t):
        d = abs(a - t) % 90.0
        return min(d, 90.0 - d) <= SQUARE_DEG

    best_t, best_l = 0.0, -1.0
    for k in range(180):
        t = k * 0.5
        ln = sum(l for a, l in edges if near(a, t))
        if ln > best_l + 1e-9:
            best_t, best_l = t, ln
    c = sum(l * l * math.cos(math.radians(4 * a)) for a, l in edges if near(a, best_t))
    s_ = sum(l * l * math.sin(math.radians(4 * a)) for a, l in edges if near(a, best_t))
    return math.atan2(s_, c) / 4 if (c or s_) else math.radians(best_t if best_t < 45 else best_t - 90)


def square(simple: Polygon, theta: float) -> Polygon | None:
    try:
        ext = square_ring(list(simple.exterior.coords)[:-1], theta)
        holes = [square_ring(list(h.coords)[:-1], theta) for h in simple.interiors]
        sq = Polygon(ext, holes).simplify(0.01, preserve_topology=True)
    except Exception:  # degenerate rings
        return None
    if (sq.is_valid and sq.geom_type == "Polygon" and abs(sq.area / simple.area - 1) <= 0.1
            and sq.hausdorff_distance(simple) <= SQUARE_MAX_MOVE_M):
        return sq
    return None


def shape(poly: Polygon, theta: float | None = None, dp: float = DP_M) -> Polygon | None:
    """Douglas-Peucker, then squared to the dominant orientation where the result stays close (else unsquared)."""
    simple = poly.simplify(dp, preserve_topology=True)
    if simple.is_empty or simple.geom_type != "Polygon":
        return None
    theta = best_angle(simple) if theta is None else theta
    return square(simple, theta) or simple


def outline_of(mask: np.ndarray, ox: float, oz: float) -> Polygon | None:
    """The polygon (outer ring, holes of MIN_HOLE_M2 or more) of a component mask whose cell (0, 0) has its centre at
    (ox, oz)."""
    rings = contour_rings(mask)
    outer = [r for r in rings if signed_area(r) > 0]
    if not outer:
        return None
    to = lambda r: [(ox + x * RES, oz + y * RES) for x, y in r]  # noqa: E731
    ext = Polygon(to(max(outer, key=signed_area)))
    inner = [Polygon(to(r)) for r in rings if signed_area(r) < 0 and abs(signed_area(r)) * RES * RES >= MIN_HOLE_M2]
    poly = Polygon(ext.exterior.coords, [h.exterior.coords for h in inner if ext.contains(h.representative_point())])
    if not poly.is_valid:
        poly = shapely.make_valid(poly)
        if poly.geom_type != "Polygon":
            poly = max(getattr(poly, "geoms", []), key=lambda g: g.area, default=None)
            if poly is None or poly.geom_type != "Polygon":
                return None
    return poly


def axis_share(poly: Polygon, theta: float = 0.0) -> float:
    """Share of the outline length (exterior and holes) within SQUARE_DEG of theta or theta + 90°."""
    tot = near = 0.0
    t = math.degrees(theta) % 90.0
    for r in [poly.exterior, *poly.interiors]:
        c = list(r.coords)
        for (x0, y0), (x1, y1) in zip(c, c[1:]):
            ln = math.hypot(x1 - x0, y1 - y0)
            d = abs(math.degrees(math.atan2(y1 - y0, x1 - x0)) % 90.0 - t) % 90.0
            tot += ln
            if min(d, 90.0 - d) <= SQUARE_DEG:
                near += ln
    return near / tot if tot else 0.0


# ---------------------------------------------------------------- rectilinear simplification

_EPS = 1e-6


def _clean(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """A rectilinear ring without repeated or collinear vertices (a zero-width spike goes too)."""
    changed = True
    while changed and len(pts) >= 3:
        changed = False
        out: list[tuple[float, float]] = []
        for p in pts:
            if out and abs(p[0] - out[-1][0]) < _EPS and abs(p[1] - out[-1][1]) < _EPS:
                changed = True
                continue
            out.append(p)
        while len(out) > 1 and abs(out[0][0] - out[-1][0]) < _EPS and abs(out[0][1] - out[-1][1]) < _EPS:
            out.pop()
            changed = True
        n = len(out)
        keep = []
        for i in range(n):
            a, b, c = out[i - 1], out[i], out[(i + 1) % n]
            if (abs(a[0] - b[0]) < _EPS and abs(b[0] - c[0]) < _EPS) or (abs(a[1] - b[1]) < _EPS and abs(b[1] - c[1]) < _EPS):
                changed = True
                continue
            keep.append(b)
        pts = keep
    return pts


def _collapse(pts, i):
    """Removes the short edge i of a rectilinear ring. A step (its neighbours run the same way): the two neighbours
    become one wall at their length-weighted level. A bump or notch (they run opposite ways): the edge moves back by
    the shorter neighbour, so that one goes. Returns the new ring, or None (a bump deeper than JOG_M stays)."""
    n = len(pts)
    a, A, B, b = pts[(i - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
    k = 0 if abs(A[1] - B[1]) < _EPS else 1          # the neighbours' level coordinate (x when edge i is horizontal)
    j = 1 - k
    lp, ln = abs(A[j] - a[j]), abs(b[j] - B[j])
    sp, sn = math.copysign(1.0, A[j] - a[j]), math.copysign(1.0, b[j] - B[j])
    new = [list(p) for p in pts]
    if sp == sn:
        lv = (A[k] * lp + B[k] * ln) / (lp + ln) if lp + ln else (A[k] + B[k]) / 2
        for t in ((i - 1) % n, i, (i + 1) % n, (i + 2) % n):
            new[t][k] = lv
    else:
        d = min(lp, ln)
        if d >= JOG_M:
            return None
        for t in (i, (i + 1) % n):
            new[t][j] = A[j] - sp * d
    return _clean([(p[0], p[1]) for p in new])


def rect_inset(ring: list[tuple[float, float]], d: float) -> list[tuple[float, float]] | None:
    """A rectilinear ring (interior on its left: a positive outer ring or a negative hole) with every edge moved d
    into the polygon, so it stays rectilinear; None where an edge would turn over (it is shorter than 2 d)."""
    n = len(ring)
    level = []
    for i in range(n):
        (x0, y0), (x1, y1) = ring[i], ring[(i + 1) % n]
        if abs(y1 - y0) < _EPS:
            level.append(("h", y0 + math.copysign(d, x1 - x0)))
        else:
            level.append(("v", x0 - math.copysign(d, y1 - y0)))
    out = []
    for i in range(n):
        (kp, lp), (kc, lc) = level[i - 1], level[i]
        if kp == kc:
            return None
        out.append((lp, lc) if kp == "v" else (lc, lp))
    for i in range(n):
        (a0, b0), (a1, b1) = ring[i], ring[(i + 1) % n]
        (c0, d0), (c1, d1) = out[i], out[(i + 1) % n]
        if (a1 - a0) * (c1 - c0) + (b1 - b0) * (d1 - d0) <= 0:
            return None
    return out


def rectilinear(ring: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Simplifies a rectilinear ring (the cell edges of a raster in its own axes): edges shorter than JOG_M go,
    shortest first (a 1 m step of a wall a little off the grid is one wall; a bump or notch under JOG_M deep is
    noise), so every corner stays exactly 90°. Each removal must leave a valid ring."""
    pts = _clean([(float(x), float(y)) for x, y in ring])
    blocked: set = set()
    sign = signed_area(pts) > 0
    for _ in range(4 * len(pts) + 8):
        n = len(pts)
        if n <= 4:
            break
        cand = []
        for i in range(n):
            (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % n]
            ln = abs(x1 - x0) + abs(y1 - y0)
            key = (round(x0, 6), round(y0, 6), round(x1, 6), round(y1, 6))
            if ln < JOG_M and key not in blocked:
                cand.append((ln, i, key))
        if not cand:
            break
        for ln, i, key in sorted(cand):
            new = _collapse(pts, i)
            if new is not None and len(new) >= 4:
                q = Polygon(new)
                if q.is_valid and (signed_area(new) > 0) == sign:
                    pts = new
                    break
            blocked.add(key)
        else:
            break
    return pts


# ---------------------------------------------------------------- levels and outlines of one component


def _shift_f(m: np.ndarray, dy: int, dx: int) -> np.ndarray:
    out = np.full_like(m, np.nan)
    h, w = m.shape
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = m[ys, xs]
    return out


def cell_median(cell: np.ndarray, y: np.ndarray, size: int) -> np.ndarray:
    """The median of y per cell index (NaN where a cell has none)."""
    out = np.full(size, np.nan)
    if cell.size:
        order = np.lexsort((y, cell))
        c, v = cell[order], y[order].astype(np.float64)
        starts = np.flatnonzero(np.r_[True, c[1:] != c[:-1]])
        ends = np.r_[starts[1:], c.size]
        out[c[starts]] = (v[(starts + ends - 1) // 2] + v[(starts + ends) // 2]) / 2
    return out


def level_heights(hgt: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Each cell's roof height for the level split: cells without returns (filled by the closing) take their
    neighbours' mean, then a 3x3 median (inside the mask) takes out cars on decks, rooftop units and stray returns."""
    import warnings

    g = np.where(mask, hgt, np.nan)
    for _ in range(50):
        empty = mask & np.isnan(g)
        if not empty.any():
            break
        acc = np.zeros_like(g)
        cnt = np.zeros_like(g)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy or dx:
                    s = _shift_f(g, dy, dx)
                    ok = ~np.isnan(s)
                    acc[ok] += s[ok]
                    cnt[ok] += 1
        fill = empty & (cnt > 0)
        if not fill.any():
            break
        g[fill] = acc[fill] / cnt[fill]
    stack = np.stack([_shift_f(g, dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)])
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        med = np.nanmedian(stack, axis=0)
    return np.where(mask, med, np.nan)


def _group_median(lab: np.ndarray, hs: np.ndarray, n: int) -> np.ndarray:
    sel = lab > 0
    return cell_median(lab[sel].astype(np.int64), hs[sel], n + 1)


def split_levels(hs: np.ndarray, mask: np.ndarray) -> tuple[np.ndarray, list[int]]:
    """The roof's levels: cells joined where neighbours differ by under CELL_STEP_M (a pitched roof or a ramp stays
    one piece; a wall between decks, and the cells straddling it, are cut), then pieces under MIN_LEVEL_M2 or under
    3 cells wide everywhere join the neighbour they share most border with, and neighbours whose median heights differ
    by under STEP_M join (smallest difference first). Returns the label raster and its labels, highest level first."""
    h, w = mask.shape
    flat = hs.ravel().tolist()
    m = mask.ravel().tolist()
    lab = [0] * (h * w)
    n = 0
    for start in np.flatnonzero(mask.ravel()).tolist():
        if lab[start]:
            continue
        n += 1
        lab[start] = n
        stack = [start]
        while stack:
            k = stack.pop()
            r, c = divmod(k, w)
            hk = flat[k]
            for kk, ok in ((k - w, r > 0), (k + w, r < h - 1), (k - 1, c > 0), (k + 1, c < w - 1)):
                if ok and m[kk] and not lab[kk] and abs(flat[kk] - hk) < CELL_STEP_M:
                    lab[kk] = n
                    stack.append(kk)
    lab = np.array(lab, np.int64).reshape(h, w)
    while True:
        ids = np.unique(lab[lab > 0])
        if ids.size <= 1:
            break
        top = int(lab.max())
        area = np.bincount(lab.ravel(), minlength=top + 1)
        core = mask.copy()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy or dx:
                    core &= _shift(lab, dy, dx) == lab
        cores = np.bincount(lab[core], minlength=top + 1)
        med = _group_median(lab, hs, top)
        pairs = []
        for a, b in ((lab[:, :-1], lab[:, 1:]), (lab[:-1, :], lab[1:, :])):
            sel = (a > 0) & (b > 0) & (a != b)
            lo, hi = np.minimum(a[sel], b[sel]), np.maximum(a[sel], b[sel])
            pairs.append(lo * (top + 1) + hi)
        keys, counts = np.unique(np.concatenate(pairs), return_counts=True)
        border: dict[int, dict[int, int]] = {}
        for key, cnt in zip(keys.tolist(), counts.tolist()):
            a, b = divmod(key, top + 1)
            border.setdefault(a, {})[b] = cnt
            border.setdefault(b, {})[a] = cnt
        small = sorted((int(area[i]), int(i)) for i in ids
                       if (area[i] * RES * RES < MIN_LEVEL_M2 or cores[i] == 0) and border.get(int(i)))
        merges: list[tuple[int, int]] = []
        if small:
            touched: set[int] = set()
            for _, i in small:
                if i in touched:
                    continue
                j = max(border[i], key=lambda j: (border[i][j], -abs(med[j] - med[i]), -j))
                if j in touched:
                    continue
                merges.append((i, j))
                touched |= {i, j}
        else:
            close = sorted((abs(med[a] - med[b]), a, b) for a in border for b in border[a]
                           if a < b and abs(med[a] - med[b]) < STEP_M)
            if close:
                _, a, b = close[0]
                merges.append((a, b) if area[a] < area[b] or (area[a] == area[b] and a > b) else (b, a))
        if not merges:
            break
        for i, j in merges:
            lab[lab == i] = j
    ids = [int(i) for i in np.unique(lab[lab > 0])]
    med = _group_median(lab, hs, int(lab.max()))
    return lab, sorted(ids, key=lambda i: (-med[i], i))


def _cell_polygon(mask: np.ndarray, u0: float, v0: float) -> Polygon | None:
    """The cell edges of a mask's largest 4-connected piece (holes of MIN_HOLE_M2 or more), cell (0, 0) at (u0, v0)."""
    from rasterio import features
    from rasterio.transform import Affine

    tr = Affine(RES, 0, u0, 0, RES, v0)
    geoms = [shapely.geometry.shape(g) for g, v in features.shapes(mask.astype(np.uint8), mask=mask, connectivity=4,
                                                                    transform=tr) if v == 1]
    if not geoms:
        return None
    cells = max(geoms, key=lambda g: (g.area, g.bounds))
    holes = [list(h.coords)[:-1] for h in cells.interiors if Polygon(h).area >= MIN_HOLE_M2]
    return orient(Polygon(cells.exterior.coords, holes), 1.0)


def oblique_wall(ms: Polygon, free: np.ndarray, u0: float, v0: float) -> float:
    """The longest straight wall of the raster outline ms (axes u, v; Douglas-Peucker 1 m) that runs more than
    SQUARE_DEG off both axes, counting only walls beside free cells (an edge running into a neighbour, a shipped
    footprint or a higher level, is cut by it later). A raster staircase gives short skewed edges; a real diagonal or
    curved wall gives long ones."""
    h, w = free.shape
    g = ms.simplify(1.0, preserve_topology=True)
    longest = 0.0
    for r in [g.exterior, *g.interiors]:
        c = list(r.coords)
        for (x0, y0), (x1, y1) in zip(c, c[1:]):
            ln = math.hypot(x1 - x0, y1 - y0)
            d = abs(math.degrees(math.atan2(y1 - y0, x1 - x0))) % 90.0
            if min(d, 90.0 - d) <= SQUARE_DEG or ln <= longest:
                continue
            n = max(1, int(ln))
            ok = 0
            for t in range(n):
                f = (t + 0.5) / n
                i = int(math.floor((y0 + (y1 - y0) * f - v0) / RES))
                j = int(math.floor((x0 + (x1 - x0) * f - u0) / RES))
                ok += any(0 <= i + di < h and 0 <= j + dj < w and free[i + di, j + dj]
                          for di in (-1, 0, 1) for dj in (-1, 0, 1))
            if ok >= 0.5 * n:
                longest = ln
    return longest


def moved_within(q: Polygon, cells: Polygon, limit: float = RECT_MOVE_M) -> bool:
    """Nowhere does q leave its cells (or leave out a part of them) in a band wider than `limit`: a 1-cell channel
    filled or a 1-cell spike cut is noise; a wall moved by more than `limit` is not."""
    diff = q.symmetric_difference(cells)
    return diff.is_empty or diff.buffer(-limit / 2).area < 0.5


def shape_level(own: np.ndarray, grown: np.ndarray, u0: float, v0: float) -> tuple[Polygon, str, Polygon, Polygon] | None:
    """One level's outline in its component's own axes (cells of RES, cell (0, 0) at (u0, v0)). `own` is the level's
    cells, `grown` the same grown into its neighbours' cells (shipped footprints and higher levels, cut away again
    later, so the trace meets them wall to wall). Its oriented rectangle where it is small (under RECT_M2) or fills
    RECT_FILL of the rectangle within RECT_MOVE_M; else the grown cells' edges simplified rectilinear (every corner
    90°) unless a free wall of OBLIQUE_WALL_M or more runs off the axes or the result strays (moved_within); else
    (curved or diagonal walls: `traceShape: 'oblique'`) the raster outline, Douglas-Peucker OBLIQUE_DP_M and its
    near-axis edges squared where it can be. Then set in by EDGE_INSET_M: a cell any return falls in reaches
    past the wall by half a cell on average. Returns (outline, kind, own cells' outline set in, grown cells' outline)
    or None."""
    mine = _cell_polygon(own, u0, v0)
    cells = _cell_polygon(grown, u0, v0)
    if mine is None or cells is None:
        return None
    rect = mine.minimum_rotated_rectangle
    if rect.geom_type != "Polygon":
        return None
    if mine.area < RECT_M2 or (not mine.interiors and mine.area / rect.area >= RECT_FILL
                               and rect.hausdorff_distance(mine) <= RECT_MOVE_M):
        q, kind, cells = orient(rect, 1.0), "rectangle", mine
    else:
        q, kind = None, "orthogonal"
        ms = outline_of(grown, u0 + 0.5 * RES, v0 + 0.5 * RES)
        if ms is not None and oblique_wall(ms, own & ~dilate(grown & ~own), u0, v0) < OBLIQUE_WALL_M:
            ext = rectilinear(list(cells.exterior.coords)[:-1])
            hs = [rectilinear(list(h.coords)[:-1]) for h in cells.interiors]
            cand = Polygon(ext, [h for h in hs if len(h) >= 4 and Polygon(h).area >= MIN_HOLE_M2])
            if not cand.is_valid:
                cand = Polygon(ext)
            if cand.is_valid and moved_within(cand, cells):
                q = cand
        if q is None and ms is not None:
            q, kind = shape(ms, 0.0, OBLIQUE_DP_M), "oblique"
        if q is None:
            return None
    inset = None
    if kind == "orthogonal":
        q = orient(q, 1.0)
        rings = [rect_inset(_clean(list(r.coords)[:-1]), EDGE_INSET_M) for r in [q.exterior, *q.interiors]]
        if all(r is not None for r in rings):
            cand = Polygon(rings[0], rings[1:])
            inset = cand if cand.is_valid else None
    q = inset if inset is not None else q.buffer(-EDGE_INSET_M, join_style="mitre")
    if q.geom_type != "Polygon":
        q = max(getattr(q, "geoms", []), key=lambda g: g.area, default=None)
    if q is None or q.is_empty:
        return None
    if kind == "oblique":
        q = q.simplify(0.05, preserve_topology=True)
    own_in = mine.buffer(-EDGE_INSET_M, join_style="mitre")
    return q, kind, own_in, cells


def outline_level(ox, oz, gx, gz, theta: float, c) -> tuple[Polygon, str, Polygon, Polygon] | None:
    """A level's outline (LiDAR frame) from its returns ox, oz, rasterised at RES in the frame turned by theta round
    c (so its walls run along the cells), grown GROW cells into the cells of the returns gx, gz (the roof under the
    shipped footprints' buffer and the higher levels: cut away again later, so walls meet), by shape_level."""
    ct, st = math.cos(theta), math.sin(theta)
    rot = lambda x, z: ((x - c.x) * ct + (z - c.y) * st, -(x - c.x) * st + (z - c.y) * ct)  # noqa: E731
    u, v = rot(ox, oz)
    gu, gv = rot(gx, gz)
    au, av = np.concatenate([u, gu]), np.concatenate([v, gv])
    u0, v0 = math.floor(float(au.min())) - 2, math.floor(float(av.min())) - 2
    w, h = int(math.ceil(float(au.max()) - u0)) + 3, int(math.ceil(float(av.max()) - v0)) + 3
    m = np.zeros((h, w), bool)
    m[((v - v0) / RES).astype(np.int64), ((u - u0) / RES).astype(np.int64)] = True
    e = m.copy()
    e[((gv - v0) / RES).astype(np.int64), ((gu - u0) / RES).astype(np.int64)] = True
    m = closing(m)
    comps = components(m)
    if not comps:
        return None
    n, rs, cs, sub = max(comps, key=lambda t: (t[0], -t[1].start, -t[2].start))
    own = np.zeros_like(m)
    own[rs, cs] = sub
    room = closing(e) & ~m
    grown = own.copy()
    for _ in range(GROW):
        grown |= dilate(grown) & room
    got = shape_level(own, grown, u0, v0)
    if got is None:
        return None
    back = [ct, -st, st, ct, c.x, c.y]
    q, kind, mine, cells = (shapely.affinity.affine_transform(g, back) if not isinstance(g, str) else g for g in got)
    return q, kind, mine, cells


def trace_component(px, pz, py, ex, ez, first: Polygon, avoid=None) -> list[dict]:
    """One component's returns (LiDAR frame) rasterised again at RES in its dominant orientation's frame, split into
    its roof levels there (split_levels), and each level outlined by outline_level, grown into the returns ex, ez
    (roof cells under the shipped footprints' buffer) and the higher levels' returns. A level that comes out oblique
    in the component's orientation is tried again in its own. Returns [{poly, kind, own, cells}] (LiDAR frame),
    highest level first."""
    if px.size == 0:
        return []
    theta = best_angle(first, avoid)
    c = first.centroid
    ct, st = math.cos(theta), math.sin(theta)
    u = (px - c.x) * ct + (pz - c.y) * st
    v = -(px - c.x) * st + (pz - c.y) * ct
    u0, v0 = math.floor(float(u.min())) - 2, math.floor(float(v.min())) - 2
    w, h = int(math.ceil(float(u.max()) - u0)) + 3, int(math.ceil(float(v.max()) - v0)) + 3
    iu, iv = ((u - u0) / RES).astype(np.int64), ((v - v0) / RES).astype(np.int64)
    m = np.zeros((h, w), bool)
    m[iv, iu] = True
    hgt = cell_median(iv * w + iu, py, h * w).reshape(h, w)
    m = closing(m)
    out = []
    for n, rs, cs, sub in sorted(components(m), key=lambda t: (-t[0], t[1].start, t[2].start)):
        if n * RES * RES < MIN_AREA_M2:
            continue
        full = np.zeros_like(m)
        full[rs, cs] = sub
        hs = level_heights(hgt, full)
        lab, ids = split_levels(hs, full)
        plab = lab[iv, iu]                      # each return's level (0: a cell outside this piece)
        gx, gz = ex, ez
        for i in ids:
            sel = plab == i
            if not sel.any():
                continue
            lx, lz = px[sel], pz[sel]
            got = outline_level(lx, lz, gx, gz, theta, c)
            if got is not None and got[1] == "oblique":
                own_first = got[3]
                t2 = best_angle(own_first, avoid)
                if abs(math.degrees(t2 - theta)) > 1.0:
                    again = outline_level(lx, lz, gx, gz, t2, own_first.centroid)
                    if again is not None and again[1] != "oblique":
                        got = again
            gx, gz = np.concatenate([gx, lx]), np.concatenate([gz, lz])
            if got is None:
                continue
            q, kind, mine, cells = got
            out.append({"poly": q, "kind": kind, "own": mine, "cells": cells})
    return out


def clip_to_free(poly: Polygon, taken: list[Polygon]) -> list[Polygon]:
    """poly less the footprints already there (shipped OSM, the higher levels and the traces before it), in pieces
    of at least MIN_AREA_M2 that are at least MIN_WIDTH_M wide somewhere (thinner slivers go)."""
    near = [g for g in taken if g.intersects(poly)]
    rest = poly.difference(shapely.union_all(near)) if near else poly
    out = []
    for g in getattr(rest, "geoms", [rest]):
        if g.geom_type != "Polygon" or g.area < MIN_AREA_M2:
            continue
        if near:
            g = g.simplify(0.02, preserve_topology=True)
        if g is not None and g.is_valid and g.area >= MIN_AREA_M2 and not g.buffer(-MIN_WIDTH_M / 2, join_style="mitre").is_empty:
            out.append(g)
    return sorted(out, key=lambda g: (-g.area, g.bounds))


def osm_overlap(poly: Polygon, shipped_hits: list[Polygon]) -> float:
    """Share of poly's area under shipped footprints (their union, so overlapping footprints count once)."""
    near = [g for g in shipped_hits if g.intersects(poly)]
    return poly.intersection(shapely.union_all(near)).area / poly.area if near and poly.area else 0.0


def against_shipped(own: Polygon, poly: Polygon, shipped_hits: list[Polygon]) -> list[Polygon] | None:
    """AC6 (no doubles with #1335): None, a dropped trace, where its traced cells (`own`, the level's own raster
    outline) overlap shipped footprints by more than MAX_OSM_OVERLAP of their area; else its squared outline `poly`
    with them cut out (clip_to_free), so no trace overlaps one."""
    if osm_overlap(own, shipped_hits) > MAX_OSM_OVERLAP:
        return None
    return clip_to_free(poly, shipped_hits)


# ---------------------------------------------------------------- inputs


def land_polygons() -> dict[str, Polygon]:
    """Each island's land inside the Miami sea (islands.json, packet-local, OSM frame)."""
    doc = json.loads(ISLANDS_JSON.read_text("utf-8"))
    sea = box(*frame.SEA_LOCAL)
    out = {}
    for it in doc["items"]:
        if it["beyondSea"] is True:
            continue
        if it["beyondSea"] == "partial":
            parts = [Polygon(p["outline"], p.get("holes") or []) for p in it["seaParts"] if not p["beyondSea"]]
            g = shapely.union_all([p if p.is_valid else shapely.make_valid(p) for p in parts])
        else:
            g = Polygon(it["outline"], it.get("holes") or [])
            g = g if g.is_valid else shapely.make_valid(g)
        out[it["id"]] = g.intersection(sea)
    return out


def changed_sites() -> dict[str, Polygon]:
    """CHANGED_SITES as packet-local polygons (OSM frame; streets.json and port.json are packet-local, #1644)."""
    out = {}
    streets = json.loads((frame.OUT / "streets.json").read_text("utf-8"))
    port = json.loads((frame.OUT / "water" / "port.json").read_text("utf-8"))
    frame.require_local(streets, "streets.json")
    frame.require_local(port, "water/port.json")
    for site in CHANGED_SITES:
        if "streets" in site:
            lines = [shapely.LineString(s["points"]) for s in streets["items"]
                     if s["osm"] in site["streets"]]
            if len(lines) != len(site["streets"]):
                raise SystemExit(f"{site['id']}: OSM ways {site['streets']} not all in streets.json")
            out[site["id"]] = shapely.union_all(lines).buffer(site["bufferM"])
        else:
            f = next(f for f in port["features"] if f.get("id") == site["port"])
            rings = f["rings"]
            out[site["id"]] = Polygon(rings[0], rings[1:]).buffer(float(f.get("uncertaintyM") or 0))
    return out


def local_poly(b: dict) -> Polygon:
    """A building record placed in the world (load_docs) as its packet-local footprint."""
    loc = frame.world_to_local
    p = Polygon([loc(x, z) for x, z in b["outline"]], [[loc(x, z) for x, z in h] for h in b.get("holes") or []])
    return p if p.is_valid else shapely.make_valid(p)


def is_trace(b: dict) -> bool:
    return b.get("footprintSource") == "lidar-trace"


def load_docs():
    """buildings.json and buildings-beyond.json placed in the world (packet-local on disk, #1644)."""
    bld = json.loads(BUILDINGS.read_text("utf-8"))
    frame.require_local(bld, "buildings.json")
    frame.place(bld, BUILDINGS)
    beyond = {"items": [], "meta": {}}
    if BEYOND.exists():
        beyond = json.loads(BEYOND.read_text("utf-8"))
        frame.require_local(beyond, "buildings-beyond.json")
        frame.place(beyond, BEYOND)
    return bld, beyond


# ---------------------------------------------------------------- tracing one island


class Tiles:
    def __init__(self):
        self.cache: dict[str, lidar.LidarTile] = {}

    def over(self, x0, z0, x1, z1) -> list[lidar.LidarTile]:
        names = lidar.lidar_tiles_for_box(x0, z0, x1, z1)
        missing = [n for n in names if not lidar.lidar_tile_path(n, "full").exists()]
        if missing:
            lidar.lidar_fetch_tiles(missing, "full")
        for n in names:
            if n not in self.cache:
                self.cache[n] = lidar.LidarTile(n, "full")
        return [self.cache[n] for n in sorted(names)]


def rasterize(polys, x0, z0, w, h) -> np.ndarray:
    """Cells (row z, column x) whose centre lies inside any of the polygons."""
    from rasterio import features
    from rasterio.transform import from_origin

    if not polys:
        return np.zeros((h, w), bool)
    # rows grow with z (south): a north-up affine with a negative y step, fed (x, -z)
    tr = from_origin(x0, -z0, RES, RES)
    flipped = [shapely.transform(p, lambda c: c * np.array([1.0, -1.0])) for p in polys]
    return features.rasterize(((g, 1) for g in flipped), out_shape=(h, w), transform=tr, fill=0, dtype="uint8").astype(bool)


def components(mask: np.ndarray):
    """4-connected components: (cell count, row slice, column slice, boolean sub-mask), in a fixed order."""
    from rasterio import features
    from rasterio.transform import Affine

    out = []
    shapes = features.shapes(mask.astype(np.uint8), mask=mask, connectivity=4)
    geoms = [shapely.geometry.shape(g) for g, v in shapes if v == 1]
    for g in geoms:
        c0, r0, c1, r1 = (int(round(v)) for v in g.bounds)
        sub = features.rasterize([(g, 1)], out_shape=(r1 - r0, c1 - c0),
                                 transform=Affine(1, 0, c0, 0, 1, r0), fill=0, dtype="uint8").astype(bool)
        sub &= mask[r0:r1, c0:c1]
        out.append((int(sub.sum()), slice(r0, r1), slice(c0, c1), sub))
    return out


def trace_island(iid, land: Polygon, shipped: list[Polygon], shipped_tree: STRtree, tiles: Tiles, isl,
                 sites: list[Polygon], post: list[Polygon], osm_recs: list[dict]) -> dict:
    """Traces one island. Outlines in packet-local metres, OSM frame, on the 0.01 m grid they ship on. Returns
    traces, dropped counts, coverage and the rasters for the plot. osm_recs[i] is the buildings.json record of
    shipped[i] (None for buildings-beyond.json)."""
    import islands as islands_mod

    sx, sz = SHIFT
    land_l = shapely.affinity.translate(land, sx, sz)            # LiDAR frame
    x0, z0, x1, z1 = land_l.buffer(MARGIN_M).bounds
    x0, z0 = math.floor(x0), math.floor(z0)
    w, h = int(math.ceil((x1 - x0) / RES)), int(math.ceil((z1 - z0) / RES))
    ts = tiles.over(x0, z0, x0 + w * RES, z0 + h * RES)
    px, pz, py, pc = lidar.lidar_points(ts, x0, z0, x0 + w * RES, z0 + h * RES)
    g2 = pc == 2
    ground, gw = ground_grid(px[g2], pz[g2], py[g2], x0, z0, w, h)
    s6 = pc == 6
    rx, rz, ry = px[s6], pz[s6], py[s6]
    gi = np.clip(((rz - z0) / GROUND_CELL_M).astype(np.int64), 0, ground.shape[0] - 1)
    gj = np.clip(((rx - x0) / GROUND_CELL_M).astype(np.int64), 0, ground.shape[1] - 1)
    above = (ry - ground[gi, gj]) >= MIN_ABOVE_GROUND_M
    ci = np.clip(((rz[above] - z0) / RES).astype(np.int64), 0, h - 1)
    cj = np.clip(((rx[above] - x0) / RES).astype(np.int64), 0, w - 1)
    roof = np.zeros((h, w), bool)
    roof[ci, cj] = True
    ax_, az_, ay_ = rx[above], rz[above], ry[above]
    pcell = ci * w + cj
    porder = np.argsort(pcell, kind="stable")
    pcell_sorted = pcell[porder]

    # shipped footprints near the island, in the LiDAR frame
    near_idx = [int(i) for i in shipped_tree.query(box(x0 - sx, z0 - sz, x0 + w - sx, z0 + h - sz))]
    near = [shipped[i] for i in near_idx]
    near_l = [shapely.affinity.translate(p, sx, sz) for p in near]
    near_tree = STRtree(near_l) if near_l else STRtree([Polygon()])
    covered = rasterize([p.buffer(FOOTPRINT_BUFFER_M, join_style="mitre") for p in near_l], x0, z0, w, h)
    on_land = rasterize([land_l], x0, z0, w, h)
    near_land = rasterize([land_l.buffer(islands_mod.SNAP_M)], x0, z0, w, h)

    grow_ok = closing(roof) & covered

    def cell_points(mask, r0, c0):
        """Indices of the above-ground class-6 returns in the mask's cells (mask cell (0, 0) = raster (r0, c0))."""
        flat = np.nonzero(mask.ravel())[0]
        cells = (flat // mask.shape[1] + r0) * w + (flat % mask.shape[1] + c0)
        lo = np.searchsorted(pcell_sorted, cells, "left")
        hi = np.searchsorted(pcell_sorted, cells, "right")
        return np.concatenate([porder[a:b] for a, b in zip(lo.tolist(), hi.tolist()) if b > a] or [np.empty(0, np.int64)])

    cand = opening(closing(roof) & ~covered)
    cand[0, :] = cand[-1, :] = cand[:, 0] = cand[:, -1] = False
    traces, dropped, moved, splits = [], Counter(), [], 0
    for n_comp, (n_cells, rs, cs, sub) in enumerate(components(cand)):
        if n_cells * RES * RES < MIN_AREA_M2:
            dropped["small"] += 1
            continue
        if (sub & on_land[rs, cs]).sum() < MIN_LAND_SHARE * n_cells:
            dropped["off-land"] += 1
            continue
        first = outline_of(sub, x0 + (cs.start + 0.5) * RES, z0 + (rs.start + 0.5) * RES)
        if first is None:
            continue
        # the component's own returns (points whose cell is one of its cells), and those of the roof cells under the
        # shipped footprints' buffer up to GROW cells round it (a level grows into them, then is cut by the footprint)
        r0, r1 = max(0, rs.start - GROW), min(h, rs.stop + GROW)
        c0, c1 = max(0, cs.start - GROW), min(w, cs.stop + GROW)
        win = np.zeros((r1 - r0, c1 - c0), bool)
        win[rs.start - r0:rs.stop - r0, cs.start - c0:cs.stop - c0] = sub
        ok = grow_ok[r0:r1, c0:c1]
        ring = win.copy()
        for _ in range(GROW):
            ring |= dilate(ring) & ok
        ring &= ~win
        idx, eidx = (cell_points(mask, r0, c0) for mask in (win, ring))
        hit = [near_l[i] for i in near_tree.query(first.buffer(AVOID_M))]
        avoid = shapely.union_all(hit).buffer(AVOID_M) if hit else None
        pieces = trace_component(ax_[idx], az_[idx], ay_[idx], ax_[eidx], az_[eidx], first, avoid)
        if not pieces:
            dropped["small"] += 1
            continue
        if len(pieces) > 1:
            splits += 1
        # the ground of the whole roof (MI0 ring round all its levels): round an upper level the ring would land on
        # the lower decks, whose planted or paved tops the LiDAR partly classes as ground
        whole = shapely.union_all([pc_["poly"] for pc_ in pieces])
        cm = lidar.lidar_measure(whole if whole.geom_type == "Polygon" else whole.convex_hull, ts, True, "full")
        if cm["groundNavd88"] is None:
            dropped["no-ground"] += 1
            continue
        higher: list[Polygon] = []
        for pc_ in pieces:
            osm_frame = shapely.affinity.translate(pc_["poly"], -sx, -sz)
            if osm_frame.area < MIN_AREA_M2:
                dropped["small"] += 1
                continue
            c = osm_frame.centroid
            if not (frame.SEA_LOCAL[0] < c.x < frame.SEA_LOCAL[2] and frame.SEA_LOCAL[1] < c.y < frame.SEA_LOCAL[3]):
                dropped["outside-sea"] += 1
                continue
            tag, _ = isl.at(osm_frame)
            if tag != iid:
                dropped["other-island"] += 1
                continue
            hits = [shipped[i] for i in shipped_tree.query(osm_frame)]
            if any(osm_frame.intersection(g).area >= MAX_OSM_OVERLAP * osm_frame.area for g in sites):
                dropped["changed-site"] += 1
                continue
            if any(osm_frame.distance(g) <= POST_2021_NEAR_M for g in post):
                dropped["post-2021-neighbour"] += 1
                continue
            # AC6 on the level's own traced cells: a double of a shipped footprint goes; else the squared outline
            # (grown into the footprints' buffer) is cut by them
            parts = against_shipped(shapely.affinity.translate(pc_["own"], -sx, -sz), osm_frame, hits)
            if parts is None:
                dropped["osm-overlap"] += 1
                continue
            mine = [t["poly"] for t in traces if t["poly"].intersects(osm_frame)] + higher
            kept = [q for p in parts for q in clip_to_free(p, mine)]
            if not kept:
                dropped["sliver"] += 1
                continue
            for part in kept:
                rec = finish(part, pc_, cm, ts, rx, rz, iid, isl, shipped, shipped_tree, osm_recs, dropped)
                if rec is None:
                    continue
                rec["comp"] = (len(pieces), n_comp)
                traces.append(rec)
                higher.append(rec["poly"])
                moved.append(rec["move"])

    # coverage: roof cells near the island's land, covered by shipped footprints or traces (both buffered)
    trace_cov = rasterize([shapely.affinity.translate(t["poly"], sx, sz).buffer(FOOTPRINT_BUFFER_M, join_style="mitre")
                           for t in traces], x0, z0, w, h)
    gone = rasterize([shapely.affinity.translate(g, sx, sz) for g in sites], x0, z0, w, h)
    mine = roof & near_land & ~gone
    # cells another island's land claims are that island's
    total = int(mine.sum())
    cov_osm = int((mine & covered).sum())
    cov_all = int((mine & (covered | trace_cov)).sum())
    return {"traces": traces, "dropped": dropped, "roofCells": total, "coveredOsm": cov_osm, "covered": cov_all,
            "raster": (roof, x0, z0, w, h), "near": near, "moved": moved, "splits": splits}


# ---------------------------------------------------------------- records


def placed(p: Polygon):
    """Rings at 0.01 m packet-local (consecutive repeats dropped; the grid buildings.json ships on, so a move of the
    frame changes no trace), placed in the world as the run's records are (frame.placed_pair, undone exactly by
    frame.unplace), and the packet-local polygon they describe."""
    def ring(r):
        pts = []
        for x, z in list(r.coords)[:-1]:
            q = [round(x, 2), round(z, 2)]
            if not pts or q != pts[-1]:
                pts.append(q)
        if len(pts) > 1 and pts[0] == pts[-1]:
            pts.pop()
        return pts

    outline = ring(p.exterior)
    holes = [h for h in (ring(i) for i in p.interiors) if len(h) >= 3]
    q = Polygon(outline, holes)
    if not q.is_valid:
        # two vertices of an oblique outline closer than the grid can cross once rounded: snap the polygon to the grid
        # with GEOS (which keeps it valid) instead, rather than lose the trace
        g = shapely.set_precision(p, 0.01)
        if g.geom_type == "Polygon" and not g.is_empty:
            g = orient(g, sign=-1.0)
            outline = ring(g.exterior)
            holes = [h for h in (ring(i) for i in g.interiors) if len(h) >= 3]
            q = Polygon(outline, holes)
    world = lambda r: [list(frame.placed_pair(x, z)) for x, z in r]  # noqa: E731
    return world(outline), [world(h) for h in holes], q


def finish(part: Polygon, piece: dict, cm: dict, ts, rx, rz, iid, isl, shipped, shipped_tree, osm_recs,
           dropped: Counter) -> dict | None:
    """One trace on the grid it ships on (0.01 m packet-local), its height by the MI0 method measured on that very
    outline (class-6 P90 inside it, 2 m in) over its whole roof's ground (cm: the MI0 ring round all the roof's levels, so a
    level split off a podium is measured from the street, not from the deck beside it), its lidarFlags as MI0
    records carry them, and `extends` where it continues an OSM building of the same roof height."""
    sx, sz = SHIFT
    p = orient(part, sign=-1.0)          # outer rings like the OSM records (negative area)
    outline, holes, q = placed(p)
    if not q.is_valid or q.area < MIN_AREA_M2:
        dropped["small"] += 1
        return None
    tag, _ = isl.at(q)
    if tag != iid:
        dropped["other-island"] += 1
        return None
    ql = shapely.affinity.translate(q, sx, sz)
    m = roof_measure(ql, ts, cm)
    if m["roofM"] is None:
        dropped["no-ground"] += 1
        return None
    if m["roofM"] < MIN_ROOF_M:
        dropped["low"] += 1
        return None
    roof = round(m["roofM"], 2)
    kind = piece["kind"]
    if kind == "rectangle" and (len(outline) != 4 or holes):
        kind = "orthogonal"                 # a rectangle cut by a neighbour
    ext, best = None, None
    for i in shipped_tree.query(q.buffer(EXTENDS_NEAR_M)):
        b = osm_recs[int(i)]
        g = shipped[int(i)]
        if b is None or q.distance(g) > EXTENDS_NEAR_M or abs(b["roofM"] - roof) > EXTENDS_ROOF_M:
            continue
        shared = q.exterior.intersection(g.buffer(EXTENDS_NEAR_M)).length
        k = (-round(shared, 3), round(abs(b["roofM"] - roof), 3), b["id"])
        if best is None or k < best:
            best, ext = k, b["id"]
    flags = list(m["flags"])
    return {"poly": q, "outline": outline, "holes": holes, "roofM": roof, "groundNavd88": cm["groundNavd88"],
            "points": int(shapely.contains_xy(ql, rx, rz).sum()), "kind": kind, "extends": ext, "flags": flags,
            "roofTopM": m["roofTopM"] if "multi-level" in flags and m["roofTopM"] else None,
            "move": piece["poly"].symmetric_difference(piece["cells"]).area / piece["cells"].length}


def roof_measure(ql: Polygon, ts, cm: dict) -> dict:
    """lidar.lidar_measure's roof on ql (LiDAR frame) over the ground of cm (its whole roof's measure), with the MI0
    flags: few-points (under lidar.MIN_ROOF roof or lidar.MIN_GROUND ground returns), ground-from-wider-ring,
    multi-level (P90 - P50 over max(3 m, 20% of the roof)); roofTopM is the highest level with real area."""
    m = lidar.lidar_measure(ql, ts, True, "full")
    g = cm["groundNavd88"]
    out = {"roofM": None, "roofTopM": None, "flags": []}
    if m["roofNavd88"] is None or g is None:
        return out
    out["roofM"] = round(m["roofNavd88"] - g, 3)
    if m["roofTopM"] is not None and m["groundNavd88"] is not None:
        out["roofTopM"] = round(m["roofTopM"] + m["groundNavd88"] - g, 3)
    flags = []
    if m["nRoof"] < lidar.MIN_ROOF or cm["nGround"] < lidar.MIN_GROUND:
        flags.append("few-points")
    if cm["groundRing"] != list(lidar.GROUND_RINGS[0]):
        flags.append("ground-from-wider-ring")
    if m["spreadM"] is not None and m["spreadM"] > max(3.0, 0.2 * out["roofM"]):
        flags.append("multi-level")
    out["flags"] = flags
    return out


def records(iid: str, traces: list[dict]) -> list[dict]:
    traces = sorted(traces, key=lambda t: (round(t["poly"].centroid.y, 2), round(t["poly"].centroid.x, 2)))
    out = []
    for n, t in enumerate(traces, 1):
        rec = {"id": f"ot-lt-{iid}-{n}", "osm": None, "footprintSource": "lidar-trace",
               "district": "brickell" if iid == "brickell-key" else "outer"}
        rec["outline"] = t["outline"]
        if t["holes"]:
            rec["holes"] = t["holes"]
        rec.update(roofM=t["roofM"], roofSource="lidar-2021", roofConfidence="measured",
                   groundNavd88=round(t["groundNavd88"], 2))
        if t["flags"]:
            rec["lidarFlags"] = t["flags"]
        if t["roofTopM"]:
            rec["roofTopM"] = round(t["roofTopM"], 2)
        rec.update(traceAreaM2=round(t["poly"].area), traceClass6Points=t["points"])
        if t["kind"] == "oblique":
            rec["traceShape"] = "oblique"     # absent: squared (a rectangle or a rectilinear outline)
        if t["extends"]:
            rec["extends"] = t["extends"]
        rec["island"] = iid
        rec["_comp"] = t["comp"]
        out.append(rec)
    return out


def carry() -> tuple[list[dict], dict | None]:
    """The committed traces and their meta, for build.py: a rebuild keeps them (lidar_trace.py --check says whether
    they are still current against the new OSM footprints). Placed in the world, like the records build.py works on
    (it writes them all back packet-local)."""
    if not BUILDINGS.exists():
        return [], None
    doc = json.loads(BUILDINGS.read_text("utf-8"))
    frame.require_local(doc, "buildings.json")
    frame.place(doc, BUILDINGS)
    return [b for b in doc["items"] if is_trace(b)], doc["meta"].get("lidarTraces")


# ---------------------------------------------------------------- run


def county_check(iid, county: list[Polygon], ours: list[Polygon], r: dict) -> dict:
    """Counts only (a local cross-check, never shipped): county footprints of the island covered at least half by a
    shipped footprint, those sharing one shipped footprint with another (merged neighbours, roof parts), and those
    with under half their cells on a 2021 class-6 roof (sheds under trees, built or rebuilt after 2021)."""
    roof, x0, z0, w, h = r["raster"]
    sx, sz = SHIFT
    tree = STRtree(ours) if ours else None
    covered, no_roof = 0, 0
    host: dict[int, int] = {}
    best_of = []
    for c in county:
        hits = tree.query(c) if tree is not None else []
        ov = {int(i): c.intersection(ours[i]).area for i in hits}
        best = max(ov, key=lambda i: (ov[i], -i), default=None)
        if sum(ov.values()) >= 0.5 * c.area:
            covered += 1
        if best is not None and ov[best] >= 0.5 * c.area:
            host[best] = host.get(best, 0) + 1
            best_of.append(best)
        cells = rasterize([shapely.affinity.translate(c, sx, sz)], x0, z0, w, h)
        n = int(cells.sum())
        if n and (roof & cells).sum() < 0.5 * n:
            no_roof += 1
    merged = sum(1 for b in best_of if host[b] > 1)
    return {"county": len(county), "covered": covered, "merged": merged, "noRoof": no_roof}


def county_footprints() -> dict[str, list[Polygon]]:
    """The packet's county footprints by island, centred inside the Miami sea (as buildings.json's rule), for the
    cross-check only: read here, counted in the register, never written to assets/."""
    doc = frame.read_packet_collection(COUNTY)
    x0, z0, x1, z1 = frame.SEA_LOCAL
    out: dict[str, list[Polygon]] = {}
    for f in doc["features"]:
        g = shapely.geometry.shape(f["geometry"])
        g = g if g.is_valid else shapely.make_valid(g)
        c = g.centroid
        if x0 < c.x < x1 and z0 < c.y < z1:
            out.setdefault(f["properties"]["island_id"], []).append(g)
    return out


def massing_check(iid, bs: list[dict], tiles: Tiles) -> list[dict]:
    """AC5 (Fisher): each building's shipped roof against the 2021 LiDAR roof measured on its own footprint (the MI0
    method), and the share of its footprint the 2021 LiDAR saw as roof (class-6 cells, as in the trace raster)."""
    sx, sz = SHIFT
    out = []
    for b in bs:
        p = shapely.affinity.translate(local_poly(b), sx, sz)
        x0, z0, x1, z1 = p.bounds
        pad = lidar.GROUND_RINGS[-1][1]
        ts = tiles.over(x0 - pad, z0 - pad, x1 + pad, z1 + pad)
        m = lidar.lidar_measure(p, ts, True, "full")
        if is_trace(b) and m["roofNavd88"] is not None:
            # a trace's ground is its whole roof's (finish()): the roof re-measured on the shipped outline over it
            m = {**m, "groundNavd88": b["groundNavd88"], "roofM": m["roofNavd88"] - b["groundNavd88"]}
        px, pz, py, pc = lidar.lidar_points(ts, x0, z0, x1, z1)
        x0, z0 = math.floor(x0), math.floor(z0)
        w, h = int(math.ceil(x1 - x0)) + 1, int(math.ceil(z1 - z0)) + 1
        cells = rasterize([p], x0, z0, w, h)
        s6 = pc == 6
        if m["groundNavd88"] is not None:       # 1 m, so a low cabana's own roof counts (the trace rule is 2.5 m)
            s6 &= (py - m["groundNavd88"]) >= 1.0
        roof = np.zeros((h, w), bool)
        ci = np.clip(((pz[s6] - z0) / RES).astype(np.int64), 0, h - 1)
        cj = np.clip(((px[s6] - x0) / RES).astype(np.int64), 0, w - 1)
        roof[ci, cj] = True
        n = int(cells.sum())
        share = float((roof & cells).sum() / n) if n else 0.0
        out.append({"id": b["id"], "island": iid, "roofM": b["roofM"], "roofSource": b["roofSource"],
                    "lidarM": m["roofM"], "share": round(share, 2), "trace": is_trace(b), "osm": b.get("osm")})
    return out


def run(plot_dir: str | None = None) -> dict:
    import grid
    import islands as islands_mod

    bld, beyond = load_docs()
    isl = islands_mod.Islands()
    lands = land_polygons()
    base = [b for b in bld["items"] if not is_trace(b)]
    shipped = [local_poly(b) for b in base] + [local_poly(b) for b in beyond["items"]]
    osm_recs = list(base) + [None] * len(beyond["items"])
    tree = STRtree(shipped)
    sites = changed_sites()
    post = [local_poly(b) for b in base if b["id"] in islands_mod.POST_2021]
    county = county_footprints()
    tiles = Tiles()
    new, stats, plots, dropped, xcheck, massing, moved, splits, examples = [], {}, {}, {}, {}, [], [], 0, []
    for iid in isl.ids:
        if iid not in lands:
            continue
        mine = [g for k, g in sites.items() if next(c for c in CHANGED_SITES if c["id"] == k)["island"] == iid]
        r = trace_island(iid, lands[iid], shipped, tree, tiles, isl, mine, post, osm_recs)
        recs = records(iid, r["traces"])
        grid.stamp(recs)
        islands_mod.stamp(recs, isl)
        bad = [b["id"] for b in recs if b.get("island") != iid]
        if bad:
            raise SystemExit(f"{iid}: traces re-tagged after rounding: {bad}")
        new += recs
        osm_here = [b for b in base if b.get("island") == iid]
        stats[iid] = {
            "osm": len(osm_here), "traced": len(recs),
            "roofAreaM2": round(r["roofCells"] * RES * RES),
            "coverageOsm": round(r["coveredOsm"] / r["roofCells"], 4) if r["roofCells"] else None,
            "coverage": round(r["covered"] / r["roofCells"], 4) if r["roofCells"] else None,
            "tracedAreaM2": sum(b["traceAreaM2"] for b in recs),
        }
        dropped[iid] = dict(sorted(r["dropped"].items()))
        moved += r["moved"]
        splits += r["splits"]
        if iid == "brickell-key":
            comps = Counter(b["_comp"] for b in recs if b["_comp"][0] > 1)
            big = max(comps, key=lambda k: (sum(b["traceAreaM2"] for b in recs if b["_comp"] == k), k), default=None)
            examples = sorted((b for b in recs if b["_comp"] == big), key=lambda b: -b["roofM"]) if big else []
        for b in recs:
            del b["_comp"]
        ours = [local_poly(b) for b in osm_here + recs]
        xcheck[iid] = county_check(iid, county.get(iid, []), ours, r)
        if iid in MASSING_ISLANDS:
            massing += massing_check(iid, osm_here + recs, tiles)
        print(f"{iid}: {len(osm_here)} OSM, {len(recs)} traced, coverage {stats[iid]['coverageOsm']} -> "
              f"{stats[iid]['coverage']}, dropped {dict(r['dropped'])}", file=sys.stderr)
        if plot_dir:
            plots[iid] = (r, recs)
    meta = {
        "source": SOURCE,
        "method": {"cellM": RES, "minAboveGroundM": MIN_ABOVE_GROUND_M, "footprintBufferM": FOOTPRINT_BUFFER_M,
                   "minAreaM2": MIN_AREA_M2, "douglasPeuckerM": DP_M, "squareDeg": SQUARE_DEG, "minRoofM": MIN_ROOF_M,
                   "maxShippedOverlap": MAX_OSM_OVERLAP, "lidarShiftM": list(SHIFT)},
        "tiles": len(tiles.cache),
        "islands": stats,
    }
    if plot_dir:
        draw_plots(plot_dir, plots)
    return {"bld": bld, "base": base, "new": new, "meta": meta, "dropped": dropped, "county": xcheck,
            "massing": massing, "lands": sorted(lands), "moved": sorted(moved), "splits": splits,
            "examples": examples}


def merge(bld: dict, base: list[dict], new: list[dict], meta: dict) -> dict:
    """The new buildings.json document (OSM records stamped, traces appended, meta and counts updated)."""
    import footprint_source
    import islands as islands_mod

    items = [dict(b) for b in base]
    footprint_source.stamp(items)
    order = {i: k for k, i in enumerate(islands_mod.Islands().ids)}
    new = sorted(new, key=lambda b: (order[b["island"]], int(b["id"].rsplit("-", 1)[1])))
    doc = {**bld, "items": items + new}
    m = dict(bld["meta"])
    m["sources"] = {**m["sources"], "lidarTraces": SOURCE}
    m["counts"] = dict(Counter(b["roofSource"] for b in doc["items"]).most_common())
    m["lidarTraces"] = meta
    doc["meta"] = m
    return doc


def text_of(doc: dict) -> str:
    """The file as build.write lays it out (one record per line), written back packet-local (#1644)."""
    import tempfile
    from pathlib import Path

    import build

    local = frame.unplace(json.loads(json.dumps(doc)), BUILDINGS)
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "buildings.json"
        build.write(p, local)
        return p.read_text("utf-8")


# ---------------------------------------------------------------- the register block


def register(res: dict, doc: dict) -> str:
    import islands as islands_mod

    counts = islands_mod.county_counts()
    meta = res["meta"]
    st = meta["islands"]
    new = [b for b in doc["items"] if is_trace(b)]
    L = [BEGIN, "", "### LiDAR-traced footprints (#1337: `footprintSource: 'lidar-trace'` in `buildings.json`)", ""]
    L.append("Generated by `tools/miami/py/lidar_trace.py` from the NOAA 2021 Miami-Dade ITD Lidar (NOAA OCM dataset "
             "10338, InPort 76028, CC0 1.0) and the committed footprints; `python3 lidar_trace.py --check` fails while "
             "`buildings.json` or this block is stale. Every roof the 2021 LiDAR sees on an island inside the Miami sea "
             "that no shipped footprint covers is traced (method: `tools/miami/README.md`, LiDAR-traced footprints). "
             "County counts below are a local cross-check of the packet (`island-building-coverage.csv` and "
             "`island-buildings.geojson`): counts only, no county geometry, id or value ships, and no county polygon "
             "is read to make a trace.")
    L.append("")
    L.append(f"- **{len(new)} traces** on {sum(1 for v in st.values() if v['traced'])} islands, "
             f"{sum(v['tracedAreaM2'] for v in st.values()):,} m² of roof, from {meta['tiles']} LiDAR tiles. Each is "
             "`osm: null`, `footprintSource: 'lidar-trace'`, id `ot-lt-<island>-<n>` (by centroid, north to south), "
             "with its own 2021 LiDAR roof (`roofSource: 'lidar-2021'`, `roofConfidence: 'measured'`), "
             "`groundNavd88`, `traceAreaM2` and `traceClass6Points`, and MI0's `lidarFlags` (and `roofTopM` on a "
             f"`multi-level` roof) where they apply ({sum(1 for b in new if b.get('lidarFlags'))} traces: "
             + ", ".join(f"{k} {n}" for k, n in Counter(f for b in new for f in b.get("lidarFlags", [])).most_common())
             + "). Every OSM record carries `footprintSource: 'osm'`.")
    obl = [b for b in new if b.get("traceShape") == "oblique"]
    mv = res["moved"]
    L.append(f"- **Squared outlines (AC1):** {len(new) - len(obl)} traces are squared: every corner 90° (or straight) "
             "except where the trace meets a neighbour's wall (it is cut by the shipped footprint or a higher level, so "
             "the shared wall is that footprint's own). Small or nearly full roofs are their oriented rectangle; the "
             f"rest are rectilinear with no jog under {JOG_M:.0f} m. {len(obl)} are `traceShape: 'oblique'` "
             f"({sum(b['traceAreaM2'] for b in obl):,} m², {sum(b['traceAreaM2'] for b in obl) / max(1, sum(b['traceAreaM2'] for b in new)):.0%} "
             f"of the traced area), where a wall of {OBLIQUE_WALL_M:.0f} m or more runs off the roof's axes (curved "
             "or diagonal: " + ", ".join(f"{b['id']} ({b['traceAreaM2']:,} m²)" for b in sorted(obl, key=lambda b: -b['traceAreaM2'])) +
             f"): Douglas-Peucker {OBLIQUE_DP_M:.0f} m, near-axis edges squared. Outlines are set in {EDGE_INSET_M} m "
             "from the 1 m cells (a cell any return falls in reaches half a cell past the wall) and lie on average "
             f"{mv[len(mv) // 2]:.2f} m (median; 95th percentile {mv[int(0.95 * (len(mv) - 1))]:.2f} m) from them "
             f"(symmetric difference over perimeter, the 0.5 m set-in included). No rectilinear outline leaves its cells in a "
             f"band wider than {RECT_MOVE_M:.0f} m, and no rectangle of a roof over {RECT_M2:.0f} m² strays more than "
             f"{RECT_MOVE_M:.0f} m from them; rectangles of smaller roofs and oblique outlines have no such bound.")
    L.append(f"- **One height per trace:** a roof whose levels step by {STEP_M} m or more is split into one trace per "
             f"level ({res['splits']} roofs split; levels under {MIN_LEVEL_M2:.0f} m², such as stair and lift housings, "
             "stay with their deck), each with its own P90 over the whole roof's ground ring (round an upper deck the "
             "ring would land on the deck below). Brickell Key's parking podium, one 17,658 m² trace at 14.6 m before, "
             "is now its decks " + ", ".join(f"{b['id']} ({b['traceAreaM2']:,} m², {b['roofM']} m)"
                                            for b in res["examples"] if b["traceAreaM2"] >= 500)
             + f" and {sum(1 for b in res['examples'] if b['traceAreaM2'] < 500)} small levels against its towers.")
    ext = [b for b in new if b.get("extends")]
    L.append(f"- **`extends` (AC6):** {len(ext)} traces ({sum(b['traceAreaM2'] for b in ext):,} m²) lie within "
             f"{EXTENDS_NEAR_M} m of an OSM footprint whose roof is within {EXTENDS_ROOF_M} m of their own: the rest of "
             "a building OSM draws too small. They carry `extends: '<that building id>'`, and the island builds merge "
             "them into that building instead of building a second box. No trace overlaps a shipped footprint (each is "
             "cut by them; a trace whose own cells overlap one by more than 10% would be dropped as a double).")

    L.append("- **Low-confidence shapes:** a trace is the 2021 roof seen from above at 1 m, not a surveyed wall line: "
             "the kit classifier (#1348) gives traces no hand-detailed facades, and the MI3 blockout (`blockout.py`) "
             "leaves them out until the island build tickets place them (#1482-#1495; Brickell Key's traces too), so "
             "nothing in the game changes with this ticket.")
    L.append("")
    L.append("#### Count and roof area per island (AC3)")
    L.append("")
    L.append("Roof = the island's 2021 class-6 cells (1 m, at least 2.5 m over the ground, on the land or within "
             f"{islands_mod.SNAP_M:.0f} m of it, less the changed sites below). Covered = cells within "
             f"{FOOTPRINT_BUFFER_M:.0f} m of a shipped footprint (OSM alone, then OSM and traces). County: footprints "
             "in the packet's county layer centred inside the Miami sea (the whole island's count in brackets where "
             "part of it lies beyond); of them, covered (half or more under our footprints), merged (sharing one "
             "of our footprints with another county polygon) and no 2021 roof (under half their cells on a 2021 "
             "class-6 roof).")
    L.append("")
    L.append("| Island | OSM | Traced | Shipped | County | Shipped / county | Roof (m²) | Covered by OSM | Covered by OSM + traces | Traced (m²) | County covered / merged / no 2021 roof |")
    L.append("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    explain = []
    for iid in islands_mod.island_ids():
        if iid not in st:
            continue
        v = st[iid]
        x = res["county"][iid]
        c = x["county"]                     # county polygons centred in the sea (the whole island's count may differ)
        shipped = v["osm"] + v["traced"]
        cov = lambda f: "" if f is None else f"{f:.1%}"  # noqa: E731
        cc = f"{c} (of {counts.get(iid, 0)})" if counts.get(iid, 0) != c else f"{c}"
        L.append(f"| {iid} | {v['osm']} | {v['traced']} | {shipped} | {cc} | {shipped / c:.0%} | {v['roofAreaM2']:,} | "
                 f"{cov(v['coverageOsm'])} | {cov(v['coverage'])} | {v['tracedAreaM2']:,} | "
                 f"{x['covered']} / {x['merged']} / {x['noRoof']} |" if c else
                 f"| {iid} | {v['osm']} | {v['traced']} | {shipped} | 0 | | {v['roofAreaM2']:,} | {cov(v['coverageOsm'])} | "
                 f"{cov(v['coverage'])} | {v['tracedAreaM2']:,} | |")
        if c and abs(shipped - c) > 0.1 * c:
            why = []
            if shipped < c:
                if x["merged"]:
                    why.append(f"{x['merged']} county polygons share one of our footprints with another (the county "
                               "layer cuts buildings into roof parts and units; a trace takes touching roofs as one)")
                if x["noRoof"]:
                    why.append(f"{x['noRoof']} county polygons have no 2021 roof under half their area (sheds and "
                               "cabanas under trees, roofs too low or too small for the 20 m² and 2.5 m rules, or "
                               "built or rebuilt after 2021)")
                left = c - x["covered"]
                if left:
                    why.append(f"{left} county polygons are under half covered by our footprints (most are among the "
                               "two groups before)")
            else:
                why.append("OSM maps small structures (sheds, cabanas, kiosks) the county layer leaves out or merges, "
                           "and a trace can split one county building where its roof is cut by a shipped footprint")
            explain.append(f"- **{iid}** ({shipped} shipped vs {c} county, {(shipped - c) / c:+.0%}): " + "; ".join(why) + ".")
    L.append("")
    under = [i for i, v in st.items() if v["coverage"] is not None and v["coverage"] < COVERAGE_TARGET]
    line = f"Every island reaches {COVERAGE_TARGET:.0%} roof coverage" + (" except " + ", ".join(under) if under else "")
    line += " (tested: `tools/miami/src/lidar-trace.test.ts`)."
    if "monument-island" in st and not st["monument-island"]["roofAreaM2"]:
        line += " Monument Island has no 2021 roof: its one footprint is the Flagler Memorial's base (OSM)."
    L.append(line)
    L.append("")
    L.append("**Where the counts differ from the county's by more than 10%:**")
    L.append("")
    L.extend(explain or ["- none"])
    L.append("")
    L.append("#### What the method misses or merges")
    L.append("")
    big = sorted(new, key=lambda b: -b["traceAreaM2"])[:8]
    L.append("- **Merged neighbours:** touching roofs of one level (terraced villas, walkways between terminal "
             "buildings) come out as one trace. Largest: " + ", ".join(
                 f"{b['id']} ({b['traceAreaM2']:,} m², {b['roofM']} m)" for b in big) + ".")
    L.append("- **Roofs under trees** are class 5 (vegetation) where the canopy hides them, and roofs under 2.5 m or "
             f"{MIN_AREA_M2:.0f} m² (sheds, cabanas, kiosks) are left out: dropped components per island: "
             + "; ".join(f"{i} " + ", ".join(f"{k} {n}" for k, n in d.items()) for i, d in res["dropped"].items() if d)
             + ". `off-land` = under half on the island's land (boats and yachts at berths, pier heads); "
             "`small` = under 20 m² after the 3 m opening; `low` = roof under 2.5 m.")
    L.append("- **Canopies and covered walkways** the LiDAR classes as building come out as thin traces: Jungle "
             "Island's winding covered walkways on Watson (ot-lt-watson-causeway-13 and its neighbours) are the clearest; "
             "the island build tickets (#1494 for Watson) build them as canopies or leave them out.")
    L.append("- **Slivers beside OSM footprints:** where OSM draws a building smaller than its roof, the rest of the "
             "roof (at least 3 m wide after the opening, and 2 m after the cut) is a trace against the OSM footprint; "
             "at the same height (within 1.5 m) it `extends` that building (above), else it is a lower or higher "
             "wing at its own height.")
    L.append("- **2021 state:** a trace is the building as it stood when the LiDAR flew (2021). Buildings OSM no "
             "longer maps but the 2021 LiDAR saw would come back; the known sites are dropped:")
    for site in CHANGED_SITES:
        L.append(f"  - {site['what']}.")
    L.append(f"  - Footprints built after 2021 (`islands.py` POST_2021: PortMiami Terminal AA and its garage): a trace "
             f"within {POST_2021_NEAR_M:.0f} m is their predecessor and is dropped.")
    L.append("  Anything else demolished between 2021 and 2026 that OSM has dropped would be rebuilt by a trace; the "
             "island build tickets check their islands against 2023+ imagery.")
    L.append("- **Not traced (beyond the sea box):** Key Biscayne and southern Virginia Key (and Di Lido's tip past the "
             "sea's north wall) lie outside `MIAMI_SEA`; their OSM footprints are in `buildings-beyond.json` (#1335). "
             "They are traced only if #1310 or #1492 asks.")
    L.append("")
    L.append("#### Fisher Island massing against the dated roof evidence (AC5, SPEC-8b-4)")
    L.append("")
    fm = [m for m in res["massing"]]
    off = [m for m in fm if m["lidarM"] is not None and abs(m["roofM"] - m["lidarM"]) > 0.5]
    none = [m for m in fm if m["lidarM"] is None]
    changed = [m for m in fm if m["share"] < 0.5 and m["lidarM"] is not None]
    L.append(f"Each of the {len(fm)} buildings of Fisher and Terminal Island ({sum(1 for m in fm if not m['trace'])} "
             f"OSM, {sum(1 for m in fm if m['trace'])} traced) against the 2021 LiDAR roof measured on its own "
             "footprint (MI0 method) and the share of the footprint the 2021 LiDAR saw as roof. The 2023 orthophoto "
             "(InPort 71599) named in the handoff-2 Fisher notes was not read here (its notes trace only the Main and "
             "Vanderbilt basins from it, no building forms): a building is listed as changed after 2021 where the "
             "2021 LiDAR saw under half its footprint as roof.")
    L.append("")
    L.append(f"- Built roof more than 0.5 m from the 2021 LiDAR roof: {len(off)}"
             + (": " + ", ".join(f"{m['id']} (built {m['roofM']} m {m['roofSource']}, LiDAR {m['lidarM']:.2f} m)"
                                 for m in sorted(off, key=lambda m: m["id"])) if off else "") + ".")
    L.append(f"- No 2021 LiDAR roof on the footprint: {len(none)}"
             + (": " + ", ".join(f"{m['id']} ({m['roofM']} m {m['roofSource']})" for m in sorted(none, key=lambda m: m["id"]))
                if none else "") + ".")
    L.append(f"- Form changed after 2021 (a 2021 roof under half the footprint; besides those above): {len(changed)}"
             + (": " + ", ".join(f"{m['id']} ({m['share']:.0%})" for m in sorted(changed, key=lambda m: m["id"]))
                if changed else "") + ". Each of these and those above is a footprint OSM draws where the 2021 LiDAR saw ground, "
             "trees or a smaller roof: built or extended after 2021, or a roof under canopy; its roof stays as shipped "
             "(`roofSource`), for the Fisher build tickets (#1489-#1491) to check against current imagery.")
    tr = [m for m in fm if m["trace"] and m["lidarM"] is not None]
    worst = max((abs(m["roofM"] - m["lidarM"]) for m in tr), default=0.0)
    L.append(f"- Traced roofs ({len(tr)}): each is measured on its own shipped outline (finish(): class-6 P90 2 m in, "
             "or 1 m in and then the outline itself where a trace is too narrow for the 2 m inset, as MI0 does, over "
             "its whole roof's ground), so re-measured here the largest difference is "
             f"{worst:.2f} m{' (none over 0.5 m)' if worst <= 0.5 else ''}.")
    L.append("- **Owner sign-off (AC5):** the 2023 orthophoto comparison of building forms that AC5 asks for was not "
             "done: no 2023 building forms were read (the handoff-2 Fisher notes take only the basins from the "
             "orthophoto). It is replaced by the 2021 roof-share check above, so a Fisher building changed between "
             "2021 and 2023 with a full 2021 roof is not caught. The Fisher build tickets (#1489-#1491) check against "
             "current imagery; the owner decides whether this substitute is enough to close AC5.")
    L.append("")
    L.append(END)
    return "\n".join(L) + "\n"


def write_block(text: str, block: str) -> str:
    """approximations.md with the block replaced, or inserted after the island blocks."""
    if BEGIN in text:
        head, rest = text.split(BEGIN, 1)
        tail = rest.split(END, 1)[1].lstrip("\n")
        return head + block + ("\n" + tail if tail else "")
    anchor = "<!-- island_realm.py: end -->"
    if anchor in text:
        head, tail = text.split(anchor, 1)
        return head + anchor + "\n\n" + block + tail
    return text.rstrip("\n") + "\n\n" + block


# ---------------------------------------------------------------- plots


def draw_plots(out_dir: str, plots: dict) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from pathlib import Path

    Path(out_dir).mkdir(parents=True, exist_ok=True)
    sx, sz = SHIFT
    for iid, (r, recs) in plots.items():
        roof, x0, z0, w, h = r["raster"]
        side = 16.0
        fig, ax = plt.subplots(figsize=(side, side * h / w) if w >= h else (side * w / h, side), dpi=150)
        # the raster is in the LiDAR frame: draw it moved back into the OSM frame of the outlines
        ax.imshow(np.where(roof, 1.0, np.nan), extent=(x0 - sx, x0 + w - sx, z0 + h - sz, z0 - sz), cmap="Blues",
                  vmin=0, vmax=1.6, interpolation="nearest", origin="upper")
        for p in r["near"]:
            for g in getattr(p, "geoms", [p]):
                xs, zs = g.exterior.xy
                ax.fill(xs, zs, facecolor="#9a9a9a", edgecolor="#555555", linewidth=0.4, alpha=0.75)
        for b in recs:
            ring = [frame.world_to_local(x, z) for x, z in b["outline"]]
            xs = [x for x, _ in ring] + [ring[0][0]]
            zs = [z for _, z in ring] + [ring[0][1]]
            ax.fill(xs, zs, facecolor="#c45ad1" if b.get("traceShape") == "oblique" else "#f28c28",
                    edgecolor="#d40000" if b.get("extends") else "#a0460a",
                    linewidth=1.0 if b.get("extends") else 0.5, alpha=0.85)
        ax.set_xlim(x0 - sx, x0 + w - sx)
        ax.set_ylim(z0 + h - sz, z0 - sz)
        ax.set_aspect("equal")
        st = f"{len(recs)} traced"
        ax.set_title(f"{iid}: OSM footprints (grey), LiDAR traces ({st}: orange squared, purple oblique, red edge "
                     "`extends` an OSM building) over 2021 class-6 roof cells (blue); packet-local metres, north up",
                     fontsize=8)
        ax.tick_params(labelsize=6)
        fig.tight_layout()
        fig.savefig(Path(out_dir) / f"{iid}.png")
        plt.close(fig)


def meta_json(doc: dict) -> dict:
    """assets/miami/meta.json with the building count and height sources of the new buildings.json."""
    mj = json.loads((frame.OUT / "meta.json").read_text("utf-8"))
    c = mj["counts"]
    c["buildings"] = len(doc["items"])
    c["lidarTraces"] = sum(1 for b in doc["items"] if is_trace(b))
    c["heightSources"] = doc["meta"]["counts"]
    mj["sources"]["lidarTraces"] = SOURCE
    return mj


def main(argv: list[str]) -> int:
    import build

    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--plot", metavar="DIR")
    a = ap.parse_args(argv)
    res = run(a.plot)
    doc = merge(res["bld"], res["base"], res["new"], res["meta"])
    text = text_of(doc)
    stale = []
    if BUILDINGS.read_text("utf-8") != text:
        stale.append("buildings.json")
        if not a.check:
            BUILDINGS.write_text(text, encoding="utf-8")
    mj = meta_json(doc)
    if json.loads((frame.OUT / "meta.json").read_text("utf-8")) != mj:
        stale.append("meta.json")
        if not a.check:
            build.write(frame.OUT / "meta.json", mj, pretty=True)
    reg = REGISTER.read_text("utf-8")
    new_reg = write_block(reg, register(res, doc))
    if new_reg != reg:
        stale.append("the LiDAR-traced block of docs/miami/approximations.md")
        if not a.check:
            REGISTER.write_text(new_reg, encoding="utf-8")
    if not a.check and stale:
        import islands as islands_mod

        islands_mod.report(write=True)        # its coverage table counts the traces
    if a.check:
        if stale:
            print("stale: " + "; ".join(stale) + ". Run python3 lidar_trace.py", file=sys.stderr)
            return 1
        print("LiDAR traces and the register block are current")
        return 0
    print("updated: " + ("; ".join(stale) if stale else "nothing (already current)"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
