"""Hand fixes from the NOAA 2021 LiDAR roof plan (docs/MIAMI-ISLAND.md section 6, docs/miami/approximations.md).

Two fixes the automatic pass can't make:

1. Hand-fixed outlines (`OUTLINE_FIXES`): an OSM footprint that misses roof the LiDAR shows is redrawn from the
   LiDAR roof plan, clipped against its neighbours' (untouched) OSM footprints, and its roof re-measured with
   lidar.py's method. The record keeps its OSM id and gets `outlineSource: 'lidar-2021-hand'`.
2. Tower shafts (`tower-in-podium` buildings): OSM draws tower and podium as one polygon, so the shaft outline is
   traced from LiDAR roof points above the midpoint between the podium roof (`roofM`) and the tower top
   (`roofTopM`), clipped inside the podium outline, and shipped as a building part
   (`pt-lidar-<buildingId>-<n>`, `outlineSource: 'lidar-2021'`) with its own roof (class-6 P90 2 m inside the
   shaft, minus the building's class-2 ground).

Only NOAA LiDAR (CC0) and the OSM outlines already in buildings.json are read: no county data.

Commands (from tools/miami/py, after `lidar.py` has its tiles; missing tiles are fetched):
    python3 handfix.py derive     # trace everything into py/handfix.json (committed: the reproducible record)
    python3 handfix.py apply      # patch assets/miami/buildings.json, meta.json and the register in place
build.py applies py/handfix.json too (apply_overrides), so a full rebuild keeps the fixes.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely import affinity
from shapely.geometry import Point, Polygon
from shapely.geometry.polygon import orient

sys.path.insert(0, str(Path(__file__).resolve().parent))
import frame  # noqa: E402

HANDFIX_FILE = Path(__file__).resolve().parent / "handfix.json"
SHIFT = (0.25, 0.75)          # LiDAR sits this far east/south of OSM (meta.json lidarShift)
CELL = 0.5                    # roof-plan raster, metres
MAX_VERTS = 16
SPILL_M = 4.0                 # a neighbouring tower's roof seen this far into a podium is its overhang
MIN_SHAFT_W = 6.0             # narrowest shaft kept, metres

# Building id -> why. The roof threshold is half the building's roof (keeps the stepped wings, drops pool bars and
# canopies) and at least 3 m.
OUTLINE_FIXES = {
    "sb-w688392280": "Clevelander (issue #1195): the OSM L misses roof the LiDAR shows",
}
# Position checks for hand-fixed outlines: (building id, packet-local anchor, tolerance m, note).
ANCHORS = {
    "sb-w688392280": ((98.37, -673.52), 3.0, "packet anchor: a county roof-part centroid"),
}


# ---------------------------------------------------------------- geometry

def ring_of(poly: Polygon):
    """Outline as the shipped data wants it: counter-clockwise on a north-up map (negative signed area in x,z),
    no repeated closing point, centimetres."""
    p = orient(poly, sign=-1.0)
    pts = [[round(x, 2), round(z, 2)] for x, z in list(p.exterior.coords)[:-1]]
    return pts


def to_world(x, z):
    """LiDAR local points to OSM-frame world metres (undo the LiDAR shift)."""
    return x - SHIFT[0] + frame.MIAMI_ORIGIN[0], z - SHIFT[1] + frame.MIAMI_ORIGIN[1]


def to_lidar_local(poly: Polygon) -> Polygon:
    """World (OSM frame) polygon to the LiDAR's local frame, as lidar.py samples it."""
    return affinity.translate(poly, SHIFT[0] - frame.MIAMI_ORIGIN[0], SHIFT[1] - frame.MIAMI_ORIGIN[1])


def raster_region(x, z, cell=CELL, close=0.75):
    """Occupied cells as polygons, gaps between points closed (mitre joins keep corners square)."""
    if x.size == 0:
        return Polygon()
    ix = np.floor(x / cell).astype(np.int64)
    iz = np.floor(z / cell).astype(np.int64)
    cells = np.unique(np.stack([ix, iz], 1), axis=0)
    boxes = shapely.box(cells[:, 0] * cell, cells[:, 1] * cell, (cells[:, 0] + 1) * cell, (cells[:, 1] + 1) * cell)
    g = shapely.union_all(boxes)
    g = g.buffer(close, join_style="mitre").buffer(-close, join_style="mitre")
    g = g.buffer(-cell, join_style="mitre").buffer(cell, join_style="mitre")    # drop one-cell spurs
    return g


def polys_of(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon" and not p.is_empty]


def raster_perimeter(x, z, cell=1.0):
    """Edges between occupied and empty cells: smallest when the grid lines up with the walls."""
    ix = np.floor((x - x.min()) / cell).astype(np.int64) + 1
    iz = np.floor((z - z.min()) / cell).astype(np.int64) + 1
    g = np.zeros((iz.max() + 2, ix.max() + 2), bool)
    g[iz, ix] = True
    return int(np.count_nonzero(g[1:, :] != g[:-1, :]) + np.count_nonzero(g[:, 1:] != g[:, :-1]))


def dominant_angle(x, z) -> float:
    """The building's grid direction (radians, 0 to 90 degrees): the rotation whose 1 m raster of the roof points
    has the shortest outline. Searched by the degree, then by 0.1 degree."""
    x = x - x.mean()
    z = z - z.mean()

    def per(a):
        ca, sa = math.cos(-a), math.sin(-a)
        return raster_perimeter(x * ca - z * sa, x * sa + z * ca)

    best = min(range(90), key=lambda d: per(math.radians(d)))
    fine = min((best + k / 10 for k in range(-10, 11)), key=lambda d: per(math.radians(d)))
    return math.radians(fine % 90)


def drop_holes(p: Polygon, min_area=25.0) -> Polygon:
    """Courtyards of real size stay; small gaps (missing returns, skylights) are filled."""
    return Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area >= min_area])


def largest(g):
    ps = polys_of(g)
    return max(ps, key=lambda p: p.area) if ps else Polygon()


def snap_edges(poly: Polygon, snap_deg=20.0):
    """Right angles: each edge within snap_deg of the grid becomes exactly horizontal or vertical (through its
    midpoint), neighbouring edges of the same kind merge (length-weighted), other edges keep their direction, and
    the corners are where consecutive lines meet. The grid is the polygon's own x/z (call it rotated)."""
    c = np.asarray(poly.exterior.coords)[:-1]
    n = len(c)
    lines = []  # (kind, point, direction, length)
    for i in range(n):
        p0, p1 = c[i], c[(i + 1) % n]
        d = p1 - p0
        ln = float(np.hypot(*d))
        if ln < 1e-6:
            continue
        ang = math.degrees(math.atan2(d[1], d[0])) % 180
        mid = (p0 + p1) / 2
        if min(ang, 180 - ang) <= snap_deg:
            lines.append(["h", mid, np.array([1.0, 0.0]), ln])
        elif abs(ang - 90) <= snap_deg:
            lines.append(["v", mid, np.array([0.0, 1.0]), ln])
        else:
            lines.append(["d", mid, d / ln, ln])
    merged = []
    for ln in lines:
        if merged and merged[-1][0] == ln[0] and ln[0] != "d":
            m = merged[-1]
            w = m[3] + ln[3]
            m[1] = (m[1] * m[3] + ln[1] * ln[3]) / w
            m[3] = w
        else:
            merged.append(ln)
    if len(merged) > 1 and merged[0][0] == merged[-1][0] and merged[0][0] != "d":
        m, l2 = merged[0], merged.pop()
        w = m[3] + l2[3]
        m[1] = (m[1] * m[3] + l2[1] * l2[3]) / w
        m[3] = w
    if len(merged) < 3:
        return None
    pts = []
    for i in range(len(merged)):
        _, p, u, _ = merged[i - 1]
        _, q, v, _ = merged[i]
        den = u[0] * v[1] - u[1] * v[0]
        if abs(den) < 1e-3:          # parallel: join at the midpoint between them
            pts.append(tuple((p + q) / 2))
            continue
        t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den
        pts.append((p[0] + t * u[0], p[1] + t * u[1]))
    g = Polygon(pts)
    if not g.is_valid or g.area <= 0:
        return None
    return g.simplify(0.01)


def ortho_fit(x, z, region: Polygon, angle: float):
    """Right-angled fit: rasterise in the building's own grid, simplify, snap the edges to the grid. Tolerance
    grows until the outline has at most MAX_VERTS corners. Returns (polygon, tolerance) or (None, None)."""
    c = region.centroid
    ca, sa = math.cos(-angle), math.sin(-angle)
    rx = c.x + (x - c.x) * ca - (z - c.y) * sa
    rz = c.y + (x - c.x) * sa + (z - c.y) * ca
    raw = drop_holes(largest(raster_region(rx, rz)))
    if raw.is_empty:
        return None, None
    for tol in (0.5, 0.75, 1.0, 1.25, 1.5, 2.0):
        g = snap_edges(raw.simplify(tol, preserve_topology=True))
        if g is not None and len(g.exterior.coords) - 1 <= MAX_VERTS:
            return affinity.rotate(g, angle, origin=c, use_radians=True), tol
    return None, None


def dp_fit(region: Polygon):
    """Douglas-Peucker fit for outlines that aren't right-angled (round or angled towers)."""
    region = drop_holes(region)
    for tol in (0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0):
        g = region.simplify(tol, preserve_topology=True)
        if len(g.exterior.coords) - 1 <= MAX_VERTS:
            return g, tol
    return region.simplify(4.0), 4.0


def fit_outline(x, z, region: Polygon):
    """The better of a right-angled and a Douglas-Peucker fit (vs the raster region); right angles win ties."""
    angle = dominant_angle(x, z)
    o, r = ortho_fit(x, z, region, angle)
    d, tol = dp_fit(region)
    err = lambda g: g.symmetric_difference(region).area / region.area  # noqa: E731
    if o is not None and err(o) <= err(d) + 0.04:
        return o, {"fit": "right-angled", "angleDeg": round(math.degrees(angle) % 90, 1), "toleranceM": r,
                   "misfit": round(err(o), 3)}
    return d, {"fit": "simplified", "toleranceM": tol, "misfit": round(err(d), 3)}


# ---------------------------------------------------------------- LiDAR

def load_points(world_poly: Polygon, pad: float):
    """Class 2 and 6 points around a world polygon, in OSM-frame world metres."""
    import lidar

    p = to_lidar_local(world_poly)
    x0, z0, x1, z1 = p.bounds
    names = lidar.lidar_tiles_for_box(x0 - pad, z0 - pad, x1 + pad, z1 + pad)
    tiles = lidar.lidar_load_tiles(names, lidar.DEFAULT_RES)
    px, pz, py, pc = lidar.lidar_points(tiles, x0 - pad, z0 - pad, x1 + pad, z1 + pad)
    wx, wz = to_world(px.astype(np.float64), pz.astype(np.float64))
    return wx, wz, py.astype(np.float64), pc, tiles


def roof_p90(outline: Polygon, wx, wz, wy, wc):
    """lidar.py's roof: class-6 P90 at least 2 m inside the edge (1 m, then the edge, for narrow shapes)."""
    import lidar

    sel = wc == 6
    rx, rz, ry = wx[sel], wz[sel], wy[sel]
    roof = np.empty(0)
    for inset in (lidar.ROOF_INSET, 1.0, 0.0):
        g = outline.buffer(-inset) if inset else outline
        if g.is_empty:
            continue
        r = ry[shapely.contains_xy(g, rx, rz)]
        if r.size > roof.size:
            roof = r
        if roof.size >= lidar.MIN_ROOF:
            break
    return roof


def measure_full(outline: Polygon, tiles):
    """lidar.py's whole measure (roof and its own ground ring) on a world outline."""
    import lidar

    return lidar.lidar_measure(to_lidar_local(outline), tiles, True, lidar.DEFAULT_RES)


# ---------------------------------------------------------------- derive

def load_buildings():
    return frame.load_placed(frame.OUT / "buildings.json")    # handfix works in world metres


def derive_outline(bid, rec, items, osm_outline):
    poly = Polygon(osm_outline)
    wx, wz, wy, wc, tiles = load_points(poly, 90.0)
    ground = rec["groundNavd88"]
    thr = max(3.0, 0.5 * rec["roofM"])
    sel = (wc == 6) & (wy - ground >= thr)
    near = poly.buffer(25.0)
    sel &= shapely.contains_xy(near, wx, wz)
    x, z = wx[sel], wz[sel]
    regions = polys_of(raster_region(x, z))
    # the main region: the one that shares most area with the OSM outline
    main = max(regions, key=lambda r: r.intersection(poly).area)
    # neighbours' OSM footprints (untouched) bound the new outline
    neigh = [Polygon(b["outline"]) for b in items
             if b["id"] != bid and Polygon(b["outline"]).intersects(near)]
    neigh_u = shapely.union_all(neigh) if neigh else Polygon()
    region = largest(main.difference(neigh_u))
    keep = shapely.contains_xy(region.buffer(CELL), x, z)
    out, fit = fit_outline(x[keep], z[keep], region)
    out = largest(out.difference(neigh_u)).simplify(0.05)
    overlaps = {}
    for b in items:
        if b["id"] == bid:
            continue
        nb = Polygon(b["outline"])
        if nb.intersects(out):
            inter = nb.intersection(out)
            if inter.area > 0.01:
                overlaps[b["id"]] = round(inter.area, 2)
    m = measure_full(out, tiles)
    ax, az = ANCHORS[bid][0] if bid in ANCHORS else (None, None)
    rec_out = {
        "outline": ring_of(out),
        "outlineSource": "lidar-2021-hand",
        "roofM": round(m["roofM"], 2),
        "groundNavd88": round(m["groundNavd88"], 2),
        "why": OUTLINE_FIXES[bid],
        "method": {"thresholdAboveGroundM": round(thr, 2), "cellM": CELL, **fit,
                   "neighboursClipped": len(neigh)},
        "osmOutline": osm_outline,
        "areaM2": {"osm": round(poly.area, 1), "lidar": round(out.area, 1)},
        "roofMWas": rec["roofM"],
    }
    if ax is not None:
        a = Point(ax + frame.MIAMI_ORIGIN[0], az + frame.MIAMI_ORIGIN[1])
        rec_out["anchor"] = {"distanceM": round(out.distance(a), 2), "osmDistanceM": round(poly.distance(a), 2)}
    rec_out["overlapM2"] = overlaps
    return rec_out


def derive_shafts(rec, items):
    """Tower shaft outlines inside a tower-in-podium polygon, and the neighbouring OSM towers whose roof spills
    into it. Roof points between the podium/top midpoint and the top tier (+5 m) count; points within SPILL_M of
    a neighbouring footprint are that neighbour's overhang (balconies, the facade, a metre of misregistration),
    so a shaft must survive with them taken away and be at least MIN_SHAFT_W wide."""
    podium = Polygon(rec["outline"])
    wx, wz, wy, wc, _ = load_points(podium, 5.0)
    ground = rec["groundNavd88"]
    lo, top = rec["roofM"], rec["roofTopM"]
    thr = lo + 0.5 * (top - lo)
    h = wy - ground
    sel = (wc == 6) & (h >= thr) & (h <= top + 5.0) & shapely.contains_xy(podium, wx, wz)
    x, z = wx[sel], wz[sel]
    region = raster_region(x, z).intersection(podium)
    neigh = [b for b in items if b["id"] != rec["id"] and Polygon(b["outline"]).distance(podium) < 1.5]
    neigh_u = shapely.union_all([Polygon(b["outline"]) for b in neigh]) if neigh else Polygon()
    own = region.difference(neigh_u)
    core = own.difference(neigh_u.buffer(SPILL_M, join_style="mitre"))
    core = core.buffer(-MIN_SHAFT_W / 2, join_style="mitre").buffer(MIN_SHAFT_W / 2, join_style="mitre")
    keep_g = core.buffer(SPILL_M, join_style="mitre").intersection(own)
    regions = sorted([r for r in polys_of(keep_g) if r.area >= 40.0], key=lambda r: -r.area)
    spill = region.difference(keep_g) if not keep_g.is_empty else region
    towers = []
    if not spill.is_empty and spill.area >= 10.0:
        for b in neigh:
            nb = Polygon(b["outline"])
            if b["roofM"] >= lo + 15.0 and nb.distance(spill) <= SPILL_M:
                towers.append({"id": b["id"], "name": b.get("name"), "roofM": b["roofM"],
                               "spillM2": round(spill.intersection(nb.buffer(SPILL_M, join_style="mitre")).area, 1)})
    shafts = []
    for r in regions:
        inside = shapely.contains_xy(r.buffer(CELL), x, z)
        out, fit = fit_outline(x[inside], z[inside], r)
        out = largest(out.intersection(podium)).simplify(0.05)
        if out.is_empty or out.area < 20:
            continue
        roof = roof_p90(out, wx, wz, wy, wc)
        if roof.size == 0:
            continue
        mrr = out.minimum_rotated_rectangle
        c = np.asarray(mrr.exterior.coords)
        e = sorted([math.dist(c[0], c[1]), math.dist(c[1], c[2])])
        shafts.append({
            "outline": ring_of(out),
            "roofM": round(float(np.percentile(roof, 90)) - ground, 2),
            "nRoof": int(roof.size),
            "areaM2": round(out.area, 1),
            "sizeM": [round(e[1], 1), round(e[0], 1)],
            "fit": fit,
        })
    return shafts, thr, towers


def part_record(bid, n, shaft):
    return {"id": f"pt-lidar-{bid}-{n}", "buildingId": bid, "outline": shaft["outline"], "roofM": shaft["roofM"],
            "roofSource": "lidar-2021", "roofConfidence": "measured", "outlineSource": "lidar-2021"}


def cmd_derive():
    d = load_buildings()
    items = d["items"]
    by = {b["id"]: b for b in items}
    old = frame.load_placed(HANDFIX_FILE) if HANDFIX_FILE.exists() else {}
    outlines = {}
    for bid in OUTLINE_FIXES:
        rec = by[bid]
        # Trace from the OSM outline, also on a re-run after the fix was applied.
        osm = (old.get("outlines", {}).get(bid) or {}).get("osmOutline") or rec["outline"]
        prev = (old.get("outlines", {}).get(bid) or {}).get("roofMWas")
        base = dict(rec, roofM=prev or rec["roofM"])
        outlines[bid] = derive_outline(bid, base, items, osm)
        print(bid, json.dumps({k: v for k, v in outlines[bid].items() if k not in ("osmOutline",)}), file=sys.stderr)
    towers = []
    skipped = []
    covered_by_parts = {}
    for p in d["parts"]:
        if p["id"].startswith("pt-lidar-") or not p.get("roofM"):
            continue
        covered_by_parts.setdefault(p["buildingId"], []).append(p)
    for b in items:
        if "tower-in-podium" not in (b.get("lidarFlags") or []):
            continue
        own = covered_by_parts.get(b["id"], [])
        best = min((abs(p["roofM"] - b["roofTopM"]) for p in own), default=None)
        if best is not None and best <= 3.0:
            skipped.append({"buildingId": b["id"], "name": b.get("name"),
                            "why": f"OSM building parts already hold the tower ({len(own)} parts, best roof "
                                   f"{best:.2f} m from roofTopM)"})
            continue
        shafts, thr, neigh_towers = derive_shafts(b, items)
        towers.append({"buildingId": b["id"], "name": b.get("name"), "podiumRoofM": b["roofM"],
                       "roofTopM": b["roofTopM"], "thresholdAboveGroundM": round(thr, 2), "shafts": shafts,
                       "neighbourTowers": neigh_towers})
        print(b["id"], b.get("name"), len(shafts), [(s["sizeM"], s["roofM"], s["fit"]) for s in shafts],
              b["roofTopM"], [(t["id"], t["roofM"], t["spillM2"]) for t in neigh_towers], file=sys.stderr)
    doc = {
        "meta": {
            "frame": frame.FRAME,
            "source": "NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (CC0), classes 2 and 6; OSM outlines "
                      "(ODbL-1.0, © OpenStreetMap contributors, via Overture Maps) for the podiums and neighbours",
            "lidarShift": list(SHIFT),
            "cellM": CELL,
            "maxVertices": MAX_VERTS,
            "tool": "tools/miami/py/handfix.py derive",
        },
        "outlines": outlines,
        "towers": towers,
        "skipped": skipped,
    }
    # Traced in world metres, written packet-local like every data file (#1644).
    HANDFIX_FILE.write_text(json.dumps(frame.unplace(doc, HANDFIX_FILE), indent=1, ensure_ascii=False) + "\n")


# ---------------------------------------------------------------- apply

def load_handfix():
    """py/handfix.json placed in the world (it is packet-local; build.py and `apply` patch world records with it)."""
    return frame.load_placed(HANDFIX_FILE) if HANDFIX_FILE.exists() else None


def apply_overrides(items, parts, hf=None):
    """Patch building records and parts in place (build.py and `apply`). Returns the number of LiDAR parts."""
    hf = hf if hf is not None else load_handfix()
    if not hf:
        return 0
    by = {b["id"]: b for b in items}
    for bid, o in hf["outlines"].items():
        b = by.get(bid)
        if not b:
            continue
        b["outline"] = o["outline"]
        b["outlineSource"] = o["outlineSource"]
        b["roofM"] = o["roofM"]
        b["groundNavd88"] = o["groundNavd88"]
    parts[:] = [p for p in parts if not p["id"].startswith("pt-lidar-")]
    n = 0
    for t in hf["towers"]:
        b = by.get(t["buildingId"])
        if not b:
            continue
        for i, s in enumerate(t["shafts"], 1):
            parts.append(part_record(t["buildingId"], i, s))
            n += 1
        b.pop("towerIds", None)
        if not t["shafts"] and t.get("neighbourTowers"):
            b["towerIds"] = [x["id"] for x in t["neighbourTowers"]]
    return n


def register_lines(hf=None):
    """The register section (build.py writes it; `apply` patches it into the committed register)."""
    hf = hf if hf is not None else load_handfix()
    if not hf:
        return []
    L = ["## Hand-fixed outlines and LiDAR tower shafts", "",
         "Traced by `tools/miami/py/handfix.py` from the NOAA 2021 LiDAR roof plan (class-6 points rasterised at "
         f"{hf['meta']['cellM']} m, gaps closed, the main region kept, fitted with right angles where the building "
         f"has them or simplified, at most {hf['meta']['maxVertices']} corners) and recorded in "
         "`tools/miami/py/handfix.json`; build.py re-applies them. Points are moved back by the LiDAR shift before "
         "the outline is drawn, so outlines sit in the OSM frame. A `tower-in-podium` polygon gets a shaft part "
         f"only where roof points between the podium/top midpoint and the top (+5 m) form a region at least "
         f"{MIN_SHAFT_W:g} m wide more than {SPILL_M:g} m from every neighbouring footprint; otherwise the tower is a "
         "neighbouring OSM building whose roof overhangs the shared edge, named in the podium's `towerIds`: "
         "MI3 builds the podium at `roofM` and leaves the tower to that footprint.", "",
         "| Building | Name | Fix | Area (m²) | Roof (m) | Method |", "| --- | --- | --- | ---: | ---: | --- |"]
    for bid, o in hf["outlines"].items():
        m = o["method"]
        fit = f"{m['fit']}, {m['toleranceM']} m"
        anc = f"; packet anchor {o['anchor']['distanceM']} m from the edge (OSM: {o['anchor']['osmDistanceM']} m)" \
            if o.get("anchor") else ""
        L.append(f"| {bid} | {o['why'].split(':')[0]} | outline from LiDAR (`lidar-2021-hand`), clipped to "
                 f"neighbours | {o['areaM2']['osm']} → {o['areaM2']['lidar']} | {o['roofMWas']} → {o['roofM']} | "
                 f"roof points ≥ {m['thresholdAboveGroundM']} m above ground; {fit}{anc} |")
    for t in hf["towers"]:
        for i, s in enumerate(t["shafts"], 1):
            f = s["fit"]
            fit = f"{f['fit']}, {f['toleranceM']} m"
            L.append(f"| {t['buildingId']} | {(t.get('name') or '').replace('|', '/')} | shaft part "
                     f"`pt-lidar-{t['buildingId']}-{i}` ({s['sizeM'][0]} × {s['sizeM'][1]} m) | {s['areaM2']} | "
                     f"{s['roofM']} (top {t['roofTopM']}, podium {t['podiumRoofM']}) | roof points ≥ "
                     f"{t['thresholdAboveGroundM']} m above ground; {fit} |")
        if not t["shafts"] and t.get("neighbourTowers"):
            nt = ", ".join(f"`{x['id']}`" + (f" {x['name']}" if x.get("name") else "") + f" ({x['roofM']} m)"
                           for x in t["neighbourTowers"])
            spill = round(sum(x["spillM2"] for x in t["neighbourTowers"]), 1)
            many = len(t["neighbourTowers"]) > 1
            what = "towers are the neighbouring OSM footprints" if many else "tower is the neighbouring OSM footprint"
            L.append(f"| {t['buildingId']} | {(t.get('name') or '').replace('|', '/')} | none: the {what} {nt}, "
                     f"listed in `towerIds` | {spill} m² of {'their' if many else 'its'} roof inside | "
                     f"top {t['roofTopM']}, podium {t['podiumRoofM']} | every roof point above "
                     f"{t['thresholdAboveGroundM']} m is within {SPILL_M:g} m of {'them' if many else 'it'} "
                     "(balconies, facade, "
                     "misregistration); no shaft of its own |")
        elif not t["shafts"]:
            L.append(f"| {t['buildingId']} | {t.get('name') or ''} | **no shaft found** | | | |")
    for s in hf.get("skipped", []):
        L.append(f"| {s['buildingId']} | {s.get('name') or ''} | none: {s['why']} | | | |")
    L.append("")
    return L


def cmd_apply():
    import build

    hf = load_handfix()
    path = frame.OUT / "buildings.json"
    d = frame.load_placed(path)
    n = apply_overrides(d["items"], d["parts"], hf)
    import grid

    grid.stamp(d["items"])  # F1 (#1569): owner points follow redrawn outlines
    d["meta"]["sources"]["handFixes"] = HANDFIX_SOURCE
    build.write(path, frame.unplace(json.loads(json.dumps(d)), path))
    mpath = frame.OUT / "meta.json"
    meta = json.loads(mpath.read_text())
    meta["counts"]["parts"] = len(d["parts"])
    meta["sources"]["handFixes"] = HANDFIX_SOURCE
    build.write(mpath, meta, pretty=True)
    rpath = frame.DOCS / "approximations.md"
    text = rpath.read_text()
    lms = frame.load_placed(frame.OUT / "landmarks.json")["items"]
    spots = build.spot_checks(d["items"], d["parts"], lms)
    before, rest = text.split("## Spot checks", 1)
    text = before + "\n".join(build.spot_lines(spots)) + "\n## Frame and datum" + rest.split("## Frame and datum", 1)[1]
    section = "\n".join(register_lines(hf)) + "\n"
    head = "## Hand-fixed outlines and LiDAR tower shafts"
    if head in text:
        before, rest = text.split(head, 1)
        after = rest.split("\n## ", 1)[1]
        text = before + section + "## " + after
    else:
        before, after = text.split("## Estimated heights", 1)
        text = before + section + "## Estimated heights" + after
    rpath.write_text(text)
    print(f"patched {len(hf['outlines'])} outlines and {n} LiDAR shaft parts", file=sys.stderr)


HANDFIX_SOURCE = ("tools/miami/py/handfix.json: outlines traced from the NOAA 2021 LiDAR roof plan (CC0) where OSM "
                  "misses roof (outlineSource lidar-2021-hand) and tower shafts inside tower-in-podium polygons "
                  "(building parts pt-lidar-*)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "derive":
        cmd_derive()
    elif cmd == "apply":
        cmd_apply()
    else:
        sys.exit(__doc__)
