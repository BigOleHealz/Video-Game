"""Per-footprint roof heights from NOAA 2021 Miami-Dade LiDAR (docs/MIAMI-ISLAND.md sections 5 to 7).

Source: NOAA OCM dataset 10338 (CC0), COPC tiles on S3, NAVD88 (GEOID18), NAD83(2011) UTM 17N (EPSG:6346).
pyproj applies no datum shift here, so the tiles' E/N go straight into frame.utm_to_local.

Method (the packet's measurement-notes.md):
    roof   = class-6 P90 of points inside the footprint and at least 2 m from its edge
    ground = class-2 P50 in a 3-12 m exterior band (wider rings if that band is empty)
    roofM  = roof - ground

Commands:
    python tools/miami/py/lidar.py heights --footprints FOOTPRINTS.json --out HEIGHTS.json [--shift dx,dz]
    python tools/miami/py/lidar.py spot [--resolutions full,0.5,1,2]
    python tools/miami/py/lidar.py shift [--footprints FOOTPRINTS.json] [--count 400]

Tiles are read once per resolution over HTTPS range requests and cached (classes 2 and 6 only, local float32
coordinates) under tools/miami/.cache/lidar/<resolution>/<tile>.npz. `heights` appends finished ids to
<out>.partial.jsonl, so an interrupted run resumes where it stopped.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import Polygon, box

sys.path.insert(0, str(Path(__file__).resolve().parent))
import frame  # noqa: E402

TILES_FILE = Path(__file__).resolve().parent / "lidar-tiles.json"
LIDAR_CACHE = frame.CACHE / "lidar"
DEFAULT_RES = "full"
KEEP_CLASSES = (2, 6)
GRID = 8.0                       # spatial index cell, metres
ROOF_INSET = 2.0                 # roof points at least this far inside the edge
GROUND_RINGS = ((3.0, 12.0), (12.0, 30.0), (30.0, 85.0))
MIN_ROOF = 20                    # below this many roof points: few-points
MIN_GROUND = 10


# ---------------------------------------------------------------- tiles

@lru_cache(maxsize=1)
def lidar_tile_index():
    d = json.loads(TILES_FILE.read_text())
    tiles = {}
    for name, (e0, n0, e1, n1) in d["tiles"].items():
        x0, z1 = frame.utm_to_local(e0, n0)
        x1, z0 = frame.utm_to_local(e1, n1)
        tiles[name] = (x0, z0, x1, z1)    # local box
    return d["base"], tiles


def lidar_res_value(res: str):
    return None if res == "full" else float(res)


def lidar_tile_path(name: str, res: str) -> Path:
    return LIDAR_CACHE / res / f"{name}.npz"


def lidar_fetch_tile(name: str, res: str = DEFAULT_RES, retries: int = 4) -> Path:
    """Read one tile at `res` (classes 2 and 6) into the cache; returns the npz path."""
    dst = lidar_tile_path(name, res)
    if dst.exists():
        return dst
    import laspy

    base, _ = lidar_tile_index()
    url = f"{base}{name}.copc.laz"
    for attempt in range(retries):
        try:
            reader = laspy.CopcReader.open(url)
            h = reader.header
            pts = reader.query(
                bounds=laspy.copc.Bounds(mins=np.asarray(h.mins[:2]), maxs=np.asarray(h.maxs[:2])),
                resolution=lidar_res_value(res),
            )
            cls = np.asarray(pts.classification, dtype=np.uint8)
            keep = np.isin(cls, KEEP_CLASSES)
            x, z = frame.utm_to_local(np.asarray(pts.x)[keep], np.asarray(pts.y)[keep])
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_suffix(".tmp.npz")
            # compact: centimetres from the tile's local box corner (uint16 spans 655 m), heights in cm (int16)
            _, tiles = lidar_tile_index()
            bx0, bz0 = tiles[name][0], tiles[name][1]
            y = np.asarray(pts.z)[keep]
            np.savez(tmp, x=np.clip(np.round((x - bx0) * 100), 0, 65535).astype(np.uint16),
                     z=np.clip(np.round((z - bz0) * 100), 0, 65535).astype(np.uint16),
                     y=np.clip(np.round(y * 100), -32768, 32767).astype(np.int16), c=cls[keep],
                     origin=np.array([bx0, bz0]))
            os.replace(tmp, dst)
            return dst
        except Exception as exc:  # network hiccups: retry
            if attempt == retries - 1:
                raise
            print(f"  retry {name}: {exc}", file=sys.stderr)
            time.sleep(2 + 3 * attempt)
    return dst


def lidar_fetch_tiles(names, res: str = DEFAULT_RES, workers: int = 6):
    todo = [n for n in sorted(set(names)) if not lidar_tile_path(n, res).exists()]
    if not todo:
        return
    t = time.time()
    print(f"fetching {len(todo)} tiles at resolution {res} ({workers} threads)", file=sys.stderr)
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(lidar_fetch_tile, n, res): n for n in todo}
        for i, f in enumerate(as_completed(futs), 1):
            f.result()
            if i % 10 == 0 or i == len(todo):
                print(f"  {i}/{len(todo)} tiles, {time.time() - t:.0f} s", file=sys.stderr)


class LidarTile:
    """A cached tile with a grid index (points sorted by cell, row-major)."""

    def __init__(self, name: str, res: str):
        d = np.load(lidar_tile_path(name, res))
        _, tiles = lidar_tile_index()
        self.box = tiles[name]
        x0, z0, x1, z1 = self.box
        self.nx = int(math.ceil((x1 - x0) / GRID)) + 1
        self.nz = int(math.ceil((z1 - z0) / GRID)) + 1
        ox, oz = d["origin"]
        x = (d["x"].astype(np.float32) * np.float32(0.01) + np.float32(ox)).astype(np.float32)
        z = (d["z"].astype(np.float32) * np.float32(0.01) + np.float32(oz)).astype(np.float32)
        y = d["y"].astype(np.float32) * np.float32(0.01)
        ix = np.clip(((x - x0) / GRID).astype(np.int64), 0, self.nx - 1)
        iz = np.clip(((z - z0) / GRID).astype(np.int64), 0, self.nz - 1)
        cell = iz * self.nx + ix
        order = np.argsort(cell, kind="stable")
        self.x, self.z, self.y, self.c = x[order], z[order], y[order], d["c"][order]
        self.start = np.searchsorted(cell[order], np.arange(self.nx * self.nz + 1))

    def window(self, x0, z0, x1, z1):
        """Indices of points in cells overlapping the box (a superset of the box)."""
        bx0, bz0 = self.box[0], self.box[1]
        i0 = max(0, int((x0 - bx0) // GRID)); i1 = min(self.nx - 1, int((x1 - bx0) // GRID))
        j0 = max(0, int((z0 - bz0) // GRID)); j1 = min(self.nz - 1, int((z1 - bz0) // GRID))
        if i1 < i0 or j1 < j0:
            return np.empty(0, np.int64)
        parts = [np.arange(self.start[j * self.nx + i0], self.start[j * self.nx + i1 + 1]) for j in range(j0, j1 + 1)]
        return np.concatenate(parts) if parts else np.empty(0, np.int64)


def lidar_tiles_for_box(x0, z0, x1, z1):
    _, tiles = lidar_tile_index()
    return [n for n, (a, b, c, d) in tiles.items() if a <= x1 and c >= x0 and b <= z1 and d >= z0]


def lidar_points(tiles_by_name, x0, z0, x1, z1):
    """x, z, y, class of points in the box, merged from every tile that covers it."""
    xs, zs, ys, cs = [], [], [], []
    for t in tiles_by_name:
        idx = t.window(x0, z0, x1, z1)
        if idx.size == 0:
            continue
        x, z = t.x[idx], t.z[idx]
        m = (x >= x0) & (x <= x1) & (z >= z0) & (z <= z1)
        # tiles overlap by ~1 cm: keep each point only from the tile whose box holds it
        bx0, bz0, bx1, bz1 = t.box
        m &= (x >= bx0) & (x < bx1) & (z >= bz0) & (z < bz1)
        xs.append(x[m]); zs.append(z[m]); ys.append(t.y[idx][m]); cs.append(t.c[idx][m])
    if not xs:
        e = np.empty(0, np.float32)
        return e, e, e, np.empty(0, np.uint8)
    return np.concatenate(xs), np.concatenate(zs), np.concatenate(ys), np.concatenate(cs)


# ---------------------------------------------------------------- measuring one footprint

def lidar_polygon(rec, shift=(0.0, 0.0)):
    dx, dz = shift
    outer = [(x + dx, z + dz) for x, z in rec["outline"]]
    holes = [[(x + dx, z + dz) for x, z in h] for h in (rec.get("holes") or [])]
    p = Polygon(outer, holes)
    if not p.is_valid:
        p = shapely.make_valid(p)
        if p.geom_type != "Polygon":
            polys = [g for g in getattr(p, "geoms", []) if g.geom_type == "Polygon"]
            p = max(polys, key=lambda g: g.area) if polys else Polygon(outer)
    return p


def lidar_top_tier(roof):
    """The highest roof level with real area: the median of the top 1 m bin holding at least 0.5% of the roof
    points (and 20), with its neighbours. Picks a tower's upper roof out of a podium-plus-tower polygon; antennas
    and stray returns are too sparse to count."""
    if roof.size < MIN_ROOF:
        return None
    lo = math.floor(float(roof.min()))
    counts = np.bincount((roof - lo).astype(np.int64))
    need = max(20, int(0.005 * roof.size))
    for k in range(counts.size - 1, -1, -1):
        if counts[k] >= need:
            sel = roof[(roof >= lo + k - 1) & (roof < lo + k + 2)]
            return float(np.median(sel))
    return None


def lidar_measure(poly, tiles, covered, res):
    """The packet's roof/ground measure for one polygon (local metres). `tiles` are LidarTile objects."""
    x0, z0, x1, z1 = poly.bounds
    pad = GROUND_RINGS[-1][1]
    px, pz, py, pc = lidar_points(tiles, x0 - pad, z0 - pad, x1 + pad, z1 + pad)
    flags = []

    inner = poly.buffer(-ROOF_INSET)
    roof_sel = pc == 6
    rx, rz, ry = px[roof_sel], pz[roof_sel], py[roof_sel]
    roof = ry[shapely.contains_xy(inner, rx, rz)] if not inner.is_empty else np.empty(0, np.float32)
    if roof.size < MIN_ROOF:
        # narrow footprint: fall back to 1 m, then to the polygon itself
        for inset in (1.0, 0.0):
            g = poly.buffer(-inset) if inset else poly
            if g.is_empty:
                continue
            r2 = ry[shapely.contains_xy(g, rx, rz)]
            if r2.size > roof.size:
                roof = r2
            if roof.size >= MIN_ROOF:
                break

    g_sel = pc == 2
    gx, gz, gy = px[g_sel], pz[g_sel], py[g_sel]
    ground = np.empty(0, np.float32)
    ring_used = None
    for k, (a, b) in enumerate(GROUND_RINGS):
        ring = poly.buffer(b, join_style="mitre").difference(poly.buffer(a, join_style="mitre"))
        gsel = gy[shapely.contains_xy(ring, gx, gz)]
        if gsel.size >= MIN_GROUND or (k == len(GROUND_RINGS) - 1 and gsel.size):
            ground, ring_used = gsel, (a, b)
            break

    out = {
        "roofNavd88": None, "groundNavd88": None, "roofM": None, "roofP50M": None, "roofP99M": None, "roofTopM": None,
        "nRoof": int(roof.size), "nGround": int(ground.size), "spreadM": None,
        "groundRing": list(ring_used) if ring_used else None, "resolution": res,
    }
    if ground.size:
        out["groundNavd88"] = round(float(np.percentile(ground, 50)), 3)
    if roof.size:
        p50, p90, p99 = (float(v) for v in np.percentile(roof, [50, 90, 99]))
        out["roofNavd88"] = round(p90, 3)
        out["spreadM"] = round(p90 - p50, 3)
        if ground.size:
            g = out["groundNavd88"]
            out["roofM"] = round(p90 - g, 3)
            out["roofP50M"] = round(p50 - g, 3)
            out["roofP99M"] = round(p99 - g, 3)
            top = lidar_top_tier(roof)
            out["roofTopM"] = None if top is None else round(top - g, 3)

    if not covered:
        flags.append("edge-of-coverage")
    if roof.size == 0:
        flags.append("no-roof-points")
    elif roof.size < MIN_ROOF or ground.size < MIN_GROUND:
        flags.append("few-points")
    if ground.size and ring_used != GROUND_RINGS[0]:
        flags.append("ground-from-wider-ring")
    if out["spreadM"] is not None and out["roofM"] is not None and out["spreadM"] > max(3.0, 0.2 * out["roofM"]):
        flags.append("multi-level")
    if ground.size == 0 and roof.size:
        flags.append("few-points")
    out["flag"] = flags[0] if flags else None
    out["flags"] = flags
    return out


# ---------------------------------------------------------------- heights over many footprints

def _coverage_union():
    _, tiles = lidar_tile_index()
    return shapely.union_all([box(*b) for b in tiles.values()])


def _measure_group(args):
    """Worker: measure a group of footprints that share a primary tile."""
    recs, res, shift = args
    cov = _coverage_union()
    cache: dict[str, LidarTile] = {}
    out = {}
    for rec in recs:
        poly = lidar_polygon(rec, shift)
        x0, z0, x1, z1 = poly.bounds
        pad = GROUND_RINGS[0][1]
        names = lidar_tiles_for_box(x0 - GROUND_RINGS[-1][1], z0 - GROUND_RINGS[-1][1],
                                    x1 + GROUND_RINGS[-1][1], z1 + GROUND_RINGS[-1][1])
        names = [n for n in names if lidar_tile_path(n, res).exists()]
        for n in names:
            if n not in cache:
                cache[n] = LidarTile(n, res)
        covered = cov.contains(poly.buffer(pad))
        r = lidar_measure(poly, [cache[n] for n in names], covered, res)
        core = lidar_tiles_for_box(x0 - pad, z0 - pad, x1 + pad, z1 + pad)
        r["tiles"] = core
        out[rec["id"]] = r
    return out


def lidar_load_footprints(path):
    """A list of {id, outline, holes?}, or {items: [...]} (the Overture importer's footprints.json)."""
    d = json.loads(Path(path).read_text())
    if isinstance(d, dict):
        d = d.get("items") or d.get("footprints") or d.get("buildings") or []
    return d


def cmd_heights(args):
    t0 = time.time()
    res = args.resolution
    shift = tuple(float(v) for v in args.shift.split(",")) if args.shift else (0.0, 0.0)
    recs = lidar_load_footprints(args.footprints)
    out_path = Path(args.out)
    partial = out_path.with_suffix(out_path.suffix + ".partial.jsonl")
    done = {}
    if partial.exists():
        for line in partial.read_text().splitlines():
            if line.strip():
                try:
                    done.update(json.loads(line))
                except json.JSONDecodeError:
                    pass  # a half-written last line from an interrupted run
    meta = {"resolution": res, "shift": list(shift)}
    meta_path = partial.with_suffix(".meta.json")
    if done and meta_path.exists() and json.loads(meta_path.read_text()) != meta:
        sys.exit(f"{partial} was made with {meta_path.read_text()}; delete it or use the same options")
    meta_path.write_text(json.dumps(meta))
    todo = [r for r in recs if str(r["id"]) not in done and r["id"] not in done]
    print(f"{len(recs)} footprints, {len(done)} already done, {len(todo)} to measure", file=sys.stderr)

    _, tiles = lidar_tile_index()
    groups: dict[str, list] = {}
    needed = set()
    for r in todo:
        xs = [p[0] for p in r["outline"]]; zs = [p[1] for p in r["outline"]]
        cx, cz = (min(xs) + max(xs)) / 2 + shift[0], (min(zs) + max(zs)) / 2 + shift[1]
        pad = GROUND_RINGS[-1][1]
        names = lidar_tiles_for_box(min(xs) + shift[0] - pad, min(zs) + shift[1] - pad,
                                    max(xs) + shift[0] + pad, max(zs) + shift[1] + pad)
        needed.update(names)
        prim = next((n for n, (a, b, c, d) in tiles.items() if a <= cx < c and b <= cz < d), "_outside")
        groups.setdefault(prim, []).append(r)
    lidar_fetch_tiles(needed, res, args.fetch_workers)
    t1 = time.time()

    jobs = []
    for prim in sorted(groups):
        g = groups[prim]
        for i in range(0, len(g), 400):
            jobs.append((g[i:i + 400], res, shift))
    n = 0
    with open(partial, "a") as fp, ProcessPoolExecutor(args.workers) as ex:
        for f in as_completed([ex.submit(_measure_group, j) for j in jobs]):
            part = f.result()
            fp.write(json.dumps(part) + "\n"); fp.flush()
            done.update(part)
            n += len(part)
            print(f"  measured {n}/{len(todo)} ({time.time() - t1:.0f} s)", file=sys.stderr)

    result = {str(r["id"]): done.get(str(r["id"]), done.get(r["id"])) for r in recs}
    out_path.write_text(json.dumps(result, separators=(",", ":")))
    summarise(result, time.time() - t0, time.time() - t1, shift, res)


def summarise(result, total_s, measure_s, shift, res):
    vals = [v for v in result.values() if v]
    counts: dict[str, int] = {}
    for v in vals:
        for f in v.get("flags") or []:
            counts[f] = counts.get(f, 0) + 1
    primary: dict[str, int] = {}
    for v in vals:
        primary[str(v["flag"])] = primary.get(str(v["flag"]), 0) + 1
    measured = sum(1 for v in vals if v["roofM"] is not None)
    print(json.dumps({
        "footprints": len(result), "measured": measured, "clean": primary.get("None", 0),
        "primaryFlag": primary, "anyFlag": counts, "shift": shift, "resolution": res,
        "seconds": round(total_s), "measureSeconds": round(measure_s),
    }, indent=1))


# ---------------------------------------------------------------- spot checks

SPOT_POLYGONS = [  # (label, packet file, polygon id, expected roofM)
    ("Clevelander 862931", "buildings-southbeach.geojson", 862931, 20.53),
    ("Breakwater 555003", "buildings-southbeach.geojson", 555003, 15.78),
    ("Breakwater lower 309520", "buildings-southbeach.geojson", 309520, 11.33),
    ("Carlyle 676474", "buildings-southbeach.geojson", 676474, 16.07),
    ("Four Seasons 485831", "buildings-brickell.geojson", 485831, 236.735),
    ("Panorama 862235", "buildings-brickell.geojson", 862235, 252.04),
]


def lidar_packet_polygons(fname):
    d = json.loads(frame.packet_file(fname).read_text())
    out = {}
    for f in d["features"]:
        g = f["geometry"]
        rings = g["coordinates"] if g["type"] == "Polygon" else max(g["coordinates"], key=lambda p: Polygon(p[0]).area)
        out[f["properties"]["id"]] = {"id": f["properties"]["id"], "outline": rings[0], "holes": rings[1:]}
    return out


def lidar_load_tiles(names, res):
    lidar_fetch_tiles(names, res)
    return [LidarTile(n, res) for n in names]


def lidar_tower_window(row, res, tiles=None):
    """The packet's tower control: class-6 P50 in a 6x6 m window within the vertical band, minus class-2 P50
    in a 30-85 m annulus."""
    x, z = float(row["local_x_m"]), float(row["local_z_m"])
    half = float(row["roof_window_m"]) / 2
    lo, hi = float(row["roof_filter_min_m_navd88"]), float(row["roof_filter_max_m_navd88"])
    a, b = float(row["ground_annulus_inner_m"]), float(row["ground_annulus_outer_m"])
    if tiles is None:
        tiles = lidar_load_tiles(lidar_tiles_for_box(x - b, z - b, x + b, z + b), res)
    px, pz, py, pc = lidar_points(tiles, x - b, z - b, x + b, z + b)
    w = (pc == 6) & (np.abs(px - x) <= half) & (np.abs(pz - z) <= half) & (py >= lo) & (py <= hi)
    d = np.hypot(px - x, pz - z)
    g = (pc == 2) & (d >= a) & (d <= b)
    if not w.any() or not g.any():
        return None, int(w.sum()), int(g.sum())
    return float(np.median(py[w]) - np.median(py[g])), int(w.sum()), int(g.sum())


def cmd_spot(args):
    rows = []
    resolutions = args.resolutions.split(",")
    polys = {}
    for _, fname, pid, _ in SPOT_POLYGONS:
        polys.setdefault(fname, lidar_packet_polygons(fname))
    towers = list(csv.DictReader(open(frame.packet_file("tower-roof-controls.csv"))))
    cov = _coverage_union()
    for res in resolutions:
        for label, fname, pid, exp in SPOT_POLYGONS:
            rec = polys[fname][pid]
            poly = lidar_polygon(rec)
            x0, z0, x1, z1 = poly.bounds
            pad = GROUND_RINGS[-1][1]
            tiles = lidar_load_tiles(lidar_tiles_for_box(x0 - pad, z0 - pad, x1 + pad, z1 + pad), res)
            r = lidar_measure(poly, tiles, cov.contains(poly.buffer(12)), res)
            got = r["roofM"]
            extra = f"roof {r['roofNavd88']} ground {r['groundNavd88']} P50 {r['roofP50M']} P99 {r['roofP99M']} top {r['roofTopM']} n {r['nRoof']}/{r['nGround']} {r['flags']}"
            rows.append((res, label, exp, got, extra))
        for row in towers:
            got, nr, ng = lidar_tower_window(row, res)
            rows.append((res, f"{row['name']} (6x6 window)", float(row["height_above_ground_m"]), got, f"n {nr}/{ng}"))
    print(f"{'res':>5}  {'check':32} {'expected':>9} {'measured':>9} {'error':>7}  detail")
    for res, label, exp, got, extra in rows:
        err = None if got is None else got - exp
        print(f"{res:>5}  {label:32} {exp:9.2f} {('-' if got is None else f'{got:9.2f}'):>9} "
              f"{('-' if err is None else f'{err:+7.2f}'):>7}  {extra}")


# ---------------------------------------------------------------- horizontal shift

def lidar_pick_separated(recs, count, gap=6.0, min_area=150.0, max_area=6000.0, seed=1):
    polys = [(r, lidar_polygon(r)) for r in recs]
    polys = [(r, p) for r, p in polys if min_area <= p.area <= max_area]
    tree = shapely.STRtree([p for _, p in polys])
    rng = np.random.default_rng(seed)
    order = rng.permutation(len(polys))
    chosen = []
    for i in order:
        r, p = polys[i]
        near = tree.query(p.buffer(gap))
        if len(near) == 1:
            chosen.append((r, p))
            if len(chosen) >= count:
                break
    return chosen


def _shift_one(args):
    recs, res, span, step = args
    offs = np.arange(-span, span + 1e-9, step)
    out = []
    cache: dict[str, LidarTile] = {}
    for rec in recs:
        p = lidar_polygon(rec)
        x0, z0, x1, z1 = p.bounds
        m = span + 3
        names = [n for n in lidar_tiles_for_box(x0 - m, z0 - m, x1 + m, z1 + m) if lidar_tile_path(n, res).exists()]
        for n in names:
            if n not in cache:
                cache[n] = LidarTile(n, res)
        px, pz, py, pc = lidar_points([cache[n] for n in names], x0 - m, z0 - m, x1 + m, z1 + m)
        s = pc == 6
        px, pz = px[s], pz[s]
        if px.size < 200:
            continue
        shapely.prepare(p)
        grid = np.zeros((offs.size, offs.size))
        for i, dx in enumerate(offs):
            for j, dz in enumerate(offs):
                grid[i, j] = shapely.contains_xy(p, px - dx, pz - dz).sum()
        i, j = np.unravel_index(np.argmax(grid), grid.shape)
        out.append({"id": rec["id"], "dx": float(offs[i]), "dz": float(offs[j]),
                    "fraction": float(grid[i, j] / max(1, grid[offs.size // 2, offs.size // 2])),
                    "grid": (grid / max(1.0, grid.max())).astype(np.float32)})
    return out


def lidar_measure_shift(recs, res, count, workers, span=3.0, step=0.25):
    chosen = lidar_pick_separated(recs, count)
    needed = set()
    for _, p in chosen:
        x0, z0, x1, z1 = p.bounds
        needed.update(lidar_tiles_for_box(x0 - 6, z0 - 6, x1 + 6, z1 + 6))
    lidar_fetch_tiles(needed, res)
    rs = [r for r, _ in chosen]
    rs.sort(key=lambda r: (round(r["outline"][0][0] / 381), round(r["outline"][0][1] / 381)))
    chunks = [(rs[i:i + 25], res, span, step) for i in range(0, len(rs), 25)]
    results = []
    with ProcessPoolExecutor(workers) as ex:
        for part in ex.map(_shift_one, chunks):
            results.extend(part)
    dx = np.array([r["dx"] for r in results]); dz = np.array([r["dz"] for r in results])
    total = np.sum([r["grid"] for r in results], axis=0)
    offs = np.arange(-span, span + 1e-9, step)
    i, j = np.unravel_index(np.argmax(total), total.shape)
    interior = (np.abs(dx) < span) & (np.abs(dz) < span)
    return {
        "buildings": len(results), "pooledBest": [float(offs[i]), float(offs[j])],
        "medianDx": float(np.median(dx[interior])), "medianDz": float(np.median(dz[interior])),
        "iqrDx": [float(v) for v in np.percentile(dx[interior], [25, 75])],
        "iqrDz": [float(v) for v in np.percentile(dz[interior], [25, 75])],
        "atSearchEdge": int((~interior).sum()),
        "meanGain": float(np.mean([r["fraction"] for r in results])),
    }


def cmd_shift(args):
    if args.footprints and Path(args.footprints).exists():
        recs = lidar_load_footprints(args.footprints)
        src = args.footprints
    else:
        recs = list(lidar_packet_polygons("buildings-southbeach.geojson").values()) + \
            list(lidar_packet_polygons("buildings-brickell.geojson").values())
        src = "packet county polygons"
    r = lidar_measure_shift(recs, args.resolution, args.count, args.workers)
    r["source"] = src
    print(json.dumps(r, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    h = sub.add_parser("heights")
    h.add_argument("--footprints", required=True)
    h.add_argument("--out", required=True)
    h.add_argument("--shift", help="dx,dz in local metres added to every footprint before measuring")
    h.add_argument("--resolution", default=DEFAULT_RES, help="COPC resolution in metres, or 'full'")
    h.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    h.add_argument("--fetch-workers", type=int, default=6)
    s = sub.add_parser("spot")
    s.add_argument("--resolutions", default="full,0.5,1,2")
    sh = sub.add_parser("shift")
    sh.add_argument("--footprints", default=str(frame.CACHE / "footprints.json"))
    sh.add_argument("--count", type=int, default=400)
    sh.add_argument("--resolution", default=DEFAULT_RES)
    sh.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    a = ap.parse_args()
    {"heights": cmd_heights, "spot": cmd_spot, "shift": cmd_shift}[a.cmd](a)


if __name__ == "__main__":
    main()
