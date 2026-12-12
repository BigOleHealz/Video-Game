"""Miami's crossings (MI4, docs/MIAMI-ISLAND.md): bridge and causeway roads as data for the game's viaducts.

For each carriageway in crossings-manifest.json:
    plan    the OSM centreline (assets/miami/streets.json, Overture), routed from `from` to `to` over items whose name
            or ref is listed, in the direction of travel
    profile NOAA 2021 Miami-Dade LiDAR (CC0) sampled every 5 m along it: class 17 (bridge deck) where OSM marks a
            bridge, else class 2 (ground, which is what the road on a causeway's fill is classed as); several decks at
            one spot (the I-95/I-395 stack) are told apart by following the previous height. Median-filtered, written
            every 10 m.
    width   measured from the class-17 deck points across the centreline on bridges (the deck's edge to edge),
            else the manifest's lanes x 3.6 m + shoulders
    controls the research packet's bridge-deck-controls.csv LiDAR samples (NOAA, CC0) re-stationed onto the OSM line:
            the packet's x/z come from county GIS, so only the distance along our own line and the elevation are kept
            (docs/MIAMI-ISLAND.md, Rights). The game's tests hold the decks within 0.3 m of them.
    approaches an optional CSV (--approaches, e.g. the coming handoff-2/crossings/bridge-approaches.csv) overriding the
            profile near its rows: columns crossing or bridge_id or carriageway; x_m, z_m (packet local) or world_x,
            world_z; and an elevation in NAVD88 metres (deck_top_m_navd88, elevation_m_navd88 or navd88_m). Rows are
            re-stationed onto the nearest carriageway of that crossing like the controls.

    python3 crossings.py [--approaches CSV] [--packet-ref 7bc65fb]
Writes assets/miami/crossings.json (schema: packages/shared/src/world/miami/crossings.ts, CrossingsData).
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import frame  # noqa: E402
import lidar  # noqa: E402

MANIFEST = Path(__file__).resolve().parent / "crossings-manifest.json"
STREETS = frame.OUT / "streets.json"
OUT = frame.OUT / "crossings.json"
CACHE = frame.CACHE / "crossings"
KEEP = (2, 17)
SAMPLE_STEP = 5.0
OUT_STEP = 10.0
ALONG = 2.5
LANE_M = 3.6
SHOULDER_M = 1.2
# Low-bridge profile (F7 #1575): on a bridge, ground-classed points count as its deck only within this of the deck's
# run (m), and a run of empty bridge stations is an estimate ('L') unless the deck reads somewhere on that bridge.
LOW_STEP = 0.35
LOW_GAP = 30.0
LOW_REACH = 15.0


# ---------------------------------------------------------------- plan

def seg_len(p):
    return sum(math.dist(p[i], p[i + 1]) for i in range(len(p) - 1))


def project(points, x, z):
    """(s along, lateral right of travel, squared distance) of (x, z)'s nearest point on the polyline."""
    best = (0.0, 0.0, float("inf"))
    run = 0.0
    for i in range(len(points) - 1):
        ax, az = points[i]
        bx, bz = points[i + 1]
        dx, dz = bx - ax, bz - az
        L = math.hypot(dx, dz)
        if L < 1e-9:
            continue
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (L * L)))
        px, pz = ax + dx * t, az + dz * t
        d2 = (x - px) ** 2 + (z - pz) ** 2
        if d2 < best[2]:
            # right of travel (x east, z south): (-dz, dx) / L
            lat = ((x - ax) * -dz + (z - az) * dx) / L
            best = (run + t * L, lat, d2)
        run += L
    return best


def cut(points, s0, s1):
    """The polyline between distances s0 and s1 along it."""
    out = []
    run = 0.0
    for i in range(len(points) - 1):
        a, b = points[i], points[i + 1]
        L = math.dist(a, b)
        for s in (s0, s1):
            pass
        if run + L >= s0 and run <= s1:
            if not out:
                t = (s0 - run) / L if L else 0
                out.append((a[0] + (b[0] - a[0]) * max(0, t), a[1] + (b[1] - a[1]) * max(0, t)))
            if run + L <= s1:
                out.append(tuple(b))
            else:
                t = (s1 - run) / L
                out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
                break
        run += L
    return out


def matches(item, names, ways=()):
    """Whether the item is one of the carriageway's roads: its name or a ref listed, or (unnamed ramps and slips) one of
    its OSM ways listed in `ways` (stable while OSM keeps the way; docs/miami/ARCHITECTURE.md §5)."""
    n, r = item.get("name") or "", item.get("ref") or ""
    if any(x == n or x in r.split(";") for x in names):
        return True
    return bool(ways) and any(w[0] in ways for w in item.get("osmWays") or [[item.get("osm")]])


def route(items, cw):
    """Chain items (end connector to start connector, one-way respected) from cw.from to cw.to."""
    names = cw.get("names", [])
    ways = set(cw.get("ways", []))
    cand = [i for i, it in enumerate(items) if matches(it, names, ways)]

    def ends(i, rev):
        c = items[i]["connectors"]
        a, b = c[0][0], c[-1][0]
        return (b, a) if rev else (a, b)

    def dirs(i):
        return (False, True) if items[i].get("oneway", "both") == "both" else ((True,) if items[i].get("oneway") == "backward" else (False,))

    def pts(i, rev):
        p = [tuple(q) for q in items[i]["points"]]
        return p[::-1] if rev else p

    fx, fz = cw["from"]
    tx, tz = cw["to"]
    starts = []
    for i in cand:
        for rev in dirs(i):
            p = pts(i, rev)
            s, _, d2 = project(p, fx, fz)
            if d2 < 20 ** 2:
                starts.append((d2, i, rev, s))
    starts.sort()
    by_start = defaultdict(list)
    for i in cand:
        for rev in dirs(i):
            by_start[ends(i, rev)[0]].append((i, rev))
    for _, i0, r0, s0 in starts:
        # breadth-first over items; stop at the first that passes `to` (after the start point when on the same item)
        prev = {(i0, r0): None}
        queue = [(i0, r0)]
        found = None
        while queue and found is None:
            nxt = []
            for node in queue:
                i, rev = node
                p = pts(i, rev)
                s, _, d2 = project(p, tx, tz)
                if d2 < 20 ** 2 and (node != (i0, r0) or s > s0):
                    found = (node, s)
                    break
                for n in by_start[ends(i, rev)[1]]:
                    if n not in prev and n[0] != i:
                        prev[n] = node
                        nxt.append(n)
            queue = nxt
        if found is None:
            continue
        chain = []
        node = found[0]
        while node is not None:
            chain.append(node)
            node = prev[node]
        chain.reverse()
        # concatenate, trimming the first and last items, collecting bridge ranges in metres along the whole line
        line, bridges, osm = [], [], []
        run = 0.0
        for k, (i, rev) in enumerate(chain):
            p = pts(i, rev)
            L = seg_len(p)
            a = s0 if k == 0 else 0.0
            b = found[1] if k == len(chain) - 1 else L
            piece = cut(p, a, b)
            it = items[i]
            ranges = [tuple(r) for r in it.get("bridgeAt", [])]
            if not ranges and it.get("bridge"):
                ranges = [(0.0, 1.0)]
            for f0, f1 in ranges:
                if rev:
                    f0, f1 = 1 - f1, 1 - f0
                r0, r1 = max(a, f0 * L), min(b, f1 * L)
                if r1 > r0 + 0.5:
                    bridges.append([run + r0 - a, run + r1 - a])
            for w in it.get("osmWays", [[it["osm"], [0, 1]]]):
                if w[0] not in osm:
                    osm.append(w[0])
            if line and piece and math.dist(line[-1], piece[0]) < 0.05:
                piece = piece[1:]
            line.extend(piece)
            run += b - a
        # merge touching bridge ranges
        bridges.sort()
        merged = []
        for r in bridges:
            if merged and r[0] <= merged[-1][1] + 1.0:
                merged[-1][1] = max(merged[-1][1], r[1])
            else:
                merged.append(list(r))
        widths = [items[i]["widthM"] for i, _ in chain]
        return line, merged, osm, widths
    raise SystemExit(f"no route for {cw['id']} from {cw['from']} to {cw['to']} over {names} {sorted(ways)}")


def simplify(points, tol=0.2):
    """Douglas-Peucker in plan."""
    if len(points) < 3:
        return list(points)
    a, b = np.array(points[0]), np.array(points[-1])
    d = b - a
    L = np.hypot(*d) or 1.0
    p = np.array(points[1:-1])
    off = np.abs((p[:, 0] - a[0]) * d[1] - (p[:, 1] - a[1]) * d[0]) / L
    k = int(np.argmax(off))
    if off[k] <= tol:
        return [points[0], points[-1]]
    left = simplify(points[: k + 2], tol)
    return left[:-1] + simplify(points[k + 1:], tol)


def stations(points, step):
    """(s, x, z, dx, dz) every `step` metres along the polyline (and at its end)."""
    out = []
    run = 0.0
    want = 0.0
    total = seg_len(points)
    for i in range(len(points) - 1):
        a, b = points[i], points[i + 1]
        L = math.dist(a, b)
        if L < 1e-9:
            continue
        dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        while want <= run + L + 1e-9 and want <= total:
            t = (want - run) / L
            out.append((want, a[0] + dx * L * t, a[1] + dz * L * t, dx, dz))
            want += step
        run += L
    if out and total - out[-1][0] > 0.5:
        a, b = points[-2], points[-1]
        L = math.dist(a, b) or 1
        out.append((total, b[0], b[1], (b[0] - a[0]) / L, (b[1] - a[1]) / L))
    return out


# ---------------------------------------------------------------- LiDAR (corridor reads, classes 2 and 17)

def corridor_points(line, pad):
    """LiDAR points (x, z world; y NAVD88; class) of the 200 m cells within `pad` of the polyline, from COPC range
    reads, cached per cell."""
    CACHE.mkdir(parents=True, exist_ok=True)
    G = 200.0
    cells = set()
    for s, px, pz, _, _ in stations(line, 20.0):
        for gi in range(int(math.floor((px - pad) / G)), int(math.floor((px + pad) / G)) + 1):
            for gj in range(int(math.floor((pz - pad) / G)), int(math.floor((pz + pad) / G)) + 1):
                cells.add((gi, gj))
    todo = [(gi, gj) for gi, gj in sorted(cells) if not (CACHE / f"c{gi}_{gj}.npz").exists()]
    if todo:
        from concurrent.futures import ThreadPoolExecutor
        print(f"  fetching {len(todo)} LiDAR cells", file=sys.stderr)
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(lambda c: fetch_cell(c[0] * G, c[1] * G, G, CACHE / f"c{c[0]}_{c[1]}.npz"), todo))
    xs, zs, ys, cs = [], [], [], []
    for gi, gj in sorted(cells):
        d = np.load(CACHE / f"c{gi}_{gj}.npz")
        xs.append(d["x"]); zs.append(d["z"]); ys.append(d["y"]); cs.append(d["c"])
    return tuple(np.concatenate(v) for v in (xs, zs, ys, cs))


def fetch_cell(wx0, wz0, G, dst):
    import laspy

    mo = frame.MIAMI_ORIGIN
    lx0, lz0 = wx0 - mo[0], wz0 - mo[1]
    lx1, lz1 = lx0 + G, lz0 + G
    base, _ = lidar.lidar_tile_index()
    names = lidar.lidar_tiles_for_box(lx0, lz0, lx1, lz1)
    e0, n1 = frame.local_to_utm(lx0, lz0)
    e1, n0 = frame.local_to_utm(lx1, lz1)
    xs, zs, ys, cs = [], [], [], []
    for name in names:
        for attempt in range(5):
            try:
                r = laspy.CopcReader.open(f"{base}{name}.copc.laz")
                pts = r.query(bounds=laspy.copc.Bounds(mins=np.array([e0, n0]), maxs=np.array([e1, n1])))
                cls = np.asarray(pts.classification, dtype=np.uint8)
                k = np.isin(cls, KEEP)
                ex, en = np.asarray(pts.x)[k], np.asarray(pts.y)[k]
                inb = (ex >= e0) & (ex < e1) & (en > n0) & (en <= n1)
                lx, lz = frame.utm_to_local(ex[inb], en[inb])
                xs.append((lx + mo[0]).astype(np.float64)); zs.append((lz + mo[1]).astype(np.float64))
                ys.append(np.asarray(pts.z)[k][inb].astype(np.float32)); cs.append(cls[k][inb])
                break
            except Exception as exc:  # network hiccups
                if attempt == 4:
                    raise
                print(f"  retry {name}: {exc}", file=sys.stderr)
                time.sleep(2 + 3 * attempt)
    if xs:
        x, z, y, c = (np.concatenate(v) for v in (xs, zs, ys, cs))
    else:
        x = z = np.empty(0); y = np.empty(0, np.float32); c = np.empty(0, np.uint8)
    tmp = dst.with_name(dst.name + ".part")
    with open(tmp, "wb") as fh:
        np.savez_compressed(fh, x=x, z=z, y=y, c=c)
    tmp.replace(dst)


def clusters(h, gap=1.2):
    """Height clusters (sorted values split where consecutive heights are more than `gap` apart)."""
    h = np.sort(h)
    cuts = np.where(np.diff(h) > gap)[0]
    return np.split(h, cuts + 1)


def sample_profile(line, bridges, half_width, low=False):
    """
    [(s, navd88 or None, code)], deck widths/offsets measured on bridges, and the raw deck samples [(s, navd88)] (each
    station's class-17 median before the profile's median filter: what a low bridge is held to).

    `low` (the low-bridge profile, F7 #1575: short river and canal bridges a metre or three over their banks): on a
    bridge only the deck (class 17) is read, never the ground under it (a bank or a seawall's top would pass the 2.5 m
    continuity test and dip the deck), so where the deck doesn't read the station stays empty for low_decks().
    """
    st = stations(line, SAMPLE_STEP)
    xs = [p[0] for p in line]; zs = [p[1] for p in line]
    pad = 25.0
    x, z, y, c = corridor_points(line, pad)
    # grid index for speed
    G = 10.0
    gx = np.floor(x / G).astype(np.int64); gz = np.floor(z / G).astype(np.int64)
    key = gx * 1_000_003 + gz
    order = np.argsort(key)
    key_s = key[order]

    def near(px, pz, r):
        out = []
        for i in range(int(math.floor((px - r) / G)), int(math.floor((px + r) / G)) + 1):
            for j in range(int(math.floor((pz - r) / G)), int(math.floor((pz + r) / G)) + 1):
                k = i * 1_000_003 + j
                a, b = np.searchsorted(key_s, k), np.searchsorted(key_s, k, side="right")
                if b > a:
                    out.append(order[a:b])
        return np.concatenate(out) if out else np.empty(0, np.int64)

    on_bridge = lambda s: any(a - 8 <= s <= b + 8 for a, b in bridges)  # noqa: E731
    prof, widths, offsets, samples = [], [], [], []
    prev = None
    grade = 0.0
    for s, px, pz, dx, dz in st:
        idx = near(px, pz, 24.0)
        ax = (x[idx] - px) * dx + (z[idx] - pz) * dz
        lat = (x[idx] - px) * -dz + (z[idx] - pz) * dx
        sel = np.abs(ax) <= ALONG
        core = sel & (np.abs(lat) <= max(1.0, half_width - 0.8))
        want = 17 if on_bridge(s) else 2
        got = None
        code = None
        # The low profile reads the ground only off its bridges (never an overpass's deck over the approach) and, on them,
        # the deck first, then ground only where it continues the deck within LOW_STEP (a deck the survey classed as
        # ground: SW 1st Street's), never a bank or a seawall's top under it.
        tries = ((17, 2) if want == 17 else (2,)) if low else (want, 2 if want == 17 else 17)
        for cls in tries:
            h = y[idx][core & (c[idx] == cls)]
            if h.size < 6:
                continue
            groups = [g for g in clusters(h) if g.size >= 4]
            if not groups:
                continue
            if prev is None or (low and want == 2 and s - prev[0] > LOW_GAP):
                # (The low profile, past a long gap: an approach found again on the far side of a bridge or an overpass's
                # shadow starts afresh rather than from the deck's grade carried on.)
                g = max(groups, key=lambda g: g.size) if cls == 17 else min(groups, key=lambda g: g[0])
            else:
                guess = prev[1] + grade * (s - prev[0])
                g = min(groups, key=lambda g: abs(float(np.median(g)) - guess))
                if abs(float(np.median(g)) - guess) > (LOW_STEP if low and want == 17 and cls == 2 else 2.5):
                    continue
            got = float(np.median(g))
            code = "D" if cls == 17 else "G"
            if on_bridge(s) and (cls == 17 or low):
                samples.append([round(s, 2), round(got, 3)])
            if cls == 17:
                # The deck's edges: its barriers stand 0.45-1.4 m over the road as class-17 lines either side; the
                # nearest each side of the centreline (a twin's median barrier included) bound this carriageway.
                m = sel & (c[idx] == 17) & (y[idx] > got + 0.45) & (y[idx] < got + 1.4) & (np.abs(lat) < half_width + 6)
                l = lat[m]
                left, right = l[l < -2.0], l[l > 2.0]
                if left.size >= 3 and right.size >= 3:
                    lo, hi = float(np.max(left)), float(np.min(right))
                    if 5 < hi - lo < 2 * half_width + 8:
                        widths.append(hi - lo + 0.9)
                        offsets.append((hi + lo) / 2)
            break
        if got is not None:
            if prev is not None and s > prev[0]:
                grade = 0.6 * grade + 0.4 * (got - prev[1]) / (s - prev[0])
            prev = (s, got)
        prof.append([s, got, code or "I"])
    return prof, widths, offsets, samples


def low_decks(prof, bridges):
    """
    The low-bridge profile's estimate (F7 #1575): where a bridge's deck doesn't read at all (no class-17 point on it: a
    steel grid leaf, a bascule caught open, a deck the 2021 survey classed as ground in places) its empty stations get
    a flat deck at the height of the highest reading within LOW_REACH either side (its approach, or the deck where part
    of it reads: never a sag over the water), marked 'L' (estimate, docs/miami/approximations.md). Gaps in a deck that reads
    stay 'I', interpolated between its samples. Returns the number of stations estimated.
    """
    flagged = 0
    for a, b in bridges:
        inside = [k for k, p in enumerate(prof) if a <= p[0] <= b]
        if not inside or any(prof[k][2] == "D" for k in inside):
            continue
        k = inside[0]
        while k <= inside[-1]:
            if prof[k][1] is not None:
                k += 1
                continue
            j = k
            while j + 1 < len(prof) and prof[j + 1][1] is None:
                j += 1
            # The readings within LOW_REACH either side of the gap (a deck classed as ground in places reads up to its
            # crest before a bascule's open leaves: SW 1st Street's).
            s0, s1 = prof[k][0] - LOW_REACH, prof[j][0] + LOW_REACH
            ends = [p[1] for p in prof if p[1] is not None and s0 <= p[0] <= s1]
            if ends:
                for i in range(k, min(j, inside[-1]) + 1):
                    prof[i][1] = max(ends)
                    prof[i][2] = "L"
                    flagged += 1
            k = j + 1
    return flagged


def estimate_decks(prof, bridges, clearance, ease=40.0):
    """Bridges the 2021 LiDAR has no deck on (I-395 was being rebuilt): `clearance` m over the ground under them, eased
    in over `ease` m from each end. Marked 'E' (estimate)."""
    for a, b in bridges:
        inside = [p for p in prof if a <= p[0] <= b]
        if not inside or sum(p[2] == "D" for p in inside) > 0.3 * len(inside):
            continue
        for p in inside:
            if p[2] == "D" or p[1] is None:
                continue
            k = min(1.0, (p[0] - a) / ease, (b - p[0]) / ease)
            k = k * k * (3 - 2 * k)
            p[1] = p[1] + clearance * k
            p[2] = "E"


def finish_profile(prof, low=False):
    """
    Gaps interpolated, a 5-sample median filter, then every OUT_STEP metres (and the end). The low profile (F7 #1575)
    keeps every 5 m station and takes a 3-sample median: its bridges are short, and a bascule's 20 m crown is the deck.
    """
    s = np.array([p[0] for p in prof])
    h = np.array([np.nan if p[1] is None else p[1] for p in prof])
    ok = ~np.isnan(h)
    if ok.sum() < 2:
        raise SystemExit("no LiDAR along a carriageway")
    h = np.interp(s, s[ok], h[ok])
    hm = h.copy()
    half = 1 if low else 2
    for i in range(len(h)):
        hm[i] = np.median(h[max(0, i - half): i + half + 1])
    codes = [p[2] for p in prof]
    out = []
    step = 1 if low else max(1, int(round(OUT_STEP / SAMPLE_STEP)))
    for i in list(range(0, len(s), step)) + ([len(s) - 1] if (len(s) - 1) % step else []):
        out.append([round(float(s[i]), 2), round(float(hm[i]), 2), codes[i]])
    return out


def height_at(profile, s):
    ss = [p[0] for p in profile]
    return float(np.interp(s, ss, [p[1] for p in profile]))


# ---------------------------------------------------------------- packet controls and approaches

# The research packets' deck samples: (commit, path). NOAA class-17 elevations; their x/z are county axes, used only to
# find the station along our own OSM line.
DECK_SAMPLES = [
    # (commit, path, x column, z column, NAVD88 column); packet local x/z
    (frame.PACKET_COMMIT, f"{frame.PACKET_DIR}/bridge-deck-controls.csv", "x_m", "z_m", "deck_top_m_navd88"),
    ("a8a17c91", f"{frame.PACKET_DIR}/islands/island-bridge-decks.csv", "x_m", "z_m", "deck_top_m_navd88"),
    # handoff 2 (branch codex/miami-specs-2, `git fetch origin codex/miami-specs-2`): class-17 medians placed on OSM, and
    # each approach's nearest deck sample. (MI4 read them at 03aca5e0, which the branch no longer holds; def0896 has the
    # same files: every carriageway's controls come out identical, checked by F7 #1575.)
    ("def0896", "docs/miami-recreation/handoff-2/crossings/bridge-deck-samples.csv", "x_m", "z_m", "deck_m_navd88"),
    ("def0896", "docs/miami-recreation/handoff-2/crossings/bridge-approaches.csv", "nearest_deck_x_m", "nearest_deck_z_m", "nearest_deck_m_navd88"),
]


def packet_rows():
    rows = []
    for ref, path, xc, zc, hc in DECK_SAMPLES:
        r = subprocess.run(["git", "-C", str(frame.ROOT), "show", f"{ref}:{path}"], capture_output=True, text=True)
        if r.returncode:
            print(f"  (deck samples {ref}:{path} not available: fetch it to use them)", file=sys.stderr)
            continue
        for row in csv.DictReader(io.StringIO(r.stdout)):
            if row.get(xc) and row.get(zc) and row.get(hc):
                rows.append({"x": float(row[xc]), "z": float(row[zc]), "h": float(row[hc]), "src": path.rsplit("/", 1)[-1]})
    return rows


def assign_controls(crossings, rows, max_lat=6.0):
    """Each deck sample to the one carriageway nearest it (within max_lat of the line, inside its length)."""
    cws = [cw for c in crossings for cw in c["carriageways"]]
    for cw in cws:
        cw["controls"] = []
    for r in rows:
        x, z = frame.local_to_world(r["x"], r["z"])
        best = None
        for cw in cws:
            line = [tuple(p) for p in cw["points"]]
            s, lat, d2 = project(line, x, z)
            if abs(lat) <= max_lat and 0.5 < s < seg_len(line) - 0.5 and (best is None or abs(lat) < best[0]):
                best = (abs(lat), cw, s)
        if best:
            best[1]["controls"].append([round(best[2], 2), round(r["h"], 3)])
    for cw in cws:
        cw["controls"].sort()


def read_approaches(path):
    rows = list(csv.DictReader(open(path)))
    if not rows:
        return {}
    cols = rows[0].keys()
    key = next((k for k in ("carriageway", "crossing", "bridge_id", "crossing_id") if k in cols), None)
    hcol = next((k for k in ("deck_top_m_navd88", "elevation_m_navd88", "navd88_m", "road_m_navd88", "z_navd88_m") if k in cols), None)
    if "x_m" in cols and "z_m" in cols:
        xy = ("x_m", "z_m", True)
    elif "world_x" in cols and "world_z" in cols:
        xy = ("world_x", "world_z", False)
    else:
        xy = None
    if not key or not hcol or not xy:
        raise SystemExit(f"approaches CSV {path}: need a crossing/carriageway/bridge_id column, x_m+z_m (packet local) or world_x+world_z, and a NAVD88 elevation column; got {list(cols)}")
    by = defaultdict(list)
    for r in rows:
        by[r[key]].append(r)
    return {"rows": by, "xy": xy, "h": hcol}


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--approaches", help="CSV of approach/deck elevations to override the LiDAR profile near its rows")
    ap.add_argument("--only", help="comma-separated crossing ids (others are kept from the existing output)")
    a = ap.parse_args()

    # Routed and measured in world metres on the placed data; written back packet-local (#1644).
    manifest = frame.load_placed(MANIFEST)
    streets = frame.load_placed(STREETS)["items"]
    deck_rows = packet_rows()
    approaches = read_approaches(a.approaches) if a.approaches else None
    only = set(a.only.split(",")) if a.only else None
    previous = {c["id"]: c for c in frame.load_placed(OUT)["crossings"]} if OUT.exists() and only else {}

    crossings = []
    report = []
    for cr in manifest["crossings"]:
        if only and cr["id"] not in only:
            if cr["id"] in previous:
                crossings.append(previous[cr["id"]])
            continue
        out_c = {k: v for k, v in cr.items() if k not in ("carriageways", "bridgeNames")}
        out_c["carriageways"] = []
        for cw in cr["carriageways"]:
            t = time.time()
            line, bridges, osm, widths = route(streets, cw)
            line = simplify(line, 0.2)
            default_w = cw["lanes"] * LANE_M + 2 * SHOULDER_M
            low = cw.get("deckProfile", cr.get("deckProfile")) == "low"
            prof, deck_w, offs, samples = sample_profile(line, bridges, max(default_w, float(np.median(widths))) / 2, low)
            if low:
                low_decks(prof, bridges)
            if cw.get("estimateClearanceM"):
                estimate_decks(prof, bridges, cw["estimateClearanceM"])
            profile = finish_profile(prof, low)
            if "widthM" in cw:
                # The manifest's own (a twin's, a deck measured edge to edge across both directions and split): it says why.
                width = cw["widthM"]
                wsrc = cw["widthSource"]
            elif deck_w:
                width = round(float(np.median(deck_w)), 1)
                wsrc = f"lidar: class-17 barrier lines either side, median of {len(deck_w)} stations"
            else:
                width = round(default_w, 1)
                wsrc = f"estimate: {cw['lanes']} lanes x {LANE_M} m + {SHOULDER_M} m shoulders"
            controls = []
            if approaches:
                rows = approaches["rows"].get(cw["id"], []) + approaches["rows"].get(cr["id"], [])
                xcol, zcol, local = approaches["xy"]
                for s_, h_ in restation(line, rows, xcol, zcol, approaches["h"], local=local, max_lat=12.0):
                    for p in profile:
                        if abs(p[0] - s_) <= OUT_STEP / 2:
                            p[1], p[2] = round(h_, 2), "A"
                    if not any(abs(p[0] - s_) < 0.5 for p in profile):
                        profile.append([s_, round(h_, 2), "A"])
                profile.sort()
            err = max((abs(height_at(profile, s) - h) for s, h in controls), default=0.0)
            codes = defaultdict(int)
            for p in profile:
                codes[p[2]] += 1
            rec = {
                "id": cw["id"], "name": cw["name"], "lanes": cw["lanes"], "widthM": width, "widthSource": wsrc,
                "ends": cw["ends"], "osmWays": osm,
                "points": [[round(x, 2), round(z, 2)] for x, z in line],
                "bridges": [[round(r0, 1), round(r1, 1)] for r0, r1 in bridges],
                "profile": profile,
                "controls": controls,
            }
            if low:
                rec["deckProfile"] = "low"
            if "twoWay" in cw:
                # Whether it carries both directions (its paint and its tender house; a crossing of one carriageway is two-way
                # unless it says not: West Flagler and SW 1st Street are one-way bridges).
                rec["twoWay"] = cw["twoWay"]
            if offs:
                rec["deckOffsetM"] = round(float(np.median(offs)), 2)
            if low:
                # Record only (the runtime copy drops it): the LiDAR deck samples the low bridge's profile is held to.
                rec["deckSamples"] = samples
            out_c["carriageways"].append(rec)
            report.append(f"{cw['id']:18s} {seg_len(line):7.0f} m  pts {len(line):4d}  bridges {len(bridges)}  width {width:5.1f} ({'lidar' if deck_w else 'est'})  profile {dict(codes)}  controls {len(controls)} max err {err:.3f} m  [{time.time() - t:.0f} s]")
            print(report[-1], file=sys.stderr)
        # span names by distance along the first carriageway's x (kept simple: the manifest's x ranges)
        if "bridgeNames" in cr:
            out_c["bridgeNames"] = cr["bridgeNames"]
        crossings.append(out_c)

    meta = {
        "generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "frame": frame.FRAME,
        "heights": "NAVD88 m (game y = navd88ToGameY)",
        "sources": {
            "plan": "ODbL-1.0, © OpenStreetMap contributors, via Overture Maps 2026-11-18.0 (assets/miami/streets.json)",
            "profile": "NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (CC0): class 17 bridge deck, class 2 ground, 5 m stations, 5-sample median",
            "width": "LiDAR class-17 barrier lines either side of the centreline (inner faces + 2 x 0.45 m) where measured, else lanes x 3.6 m + shoulders",
            "controls": "research packets 7bc65fb bridge-deck-controls.csv, a8a17c91 islands/island-bridge-decks.csv and def0896 (codex/miami-specs-2) handoff-2 crossings (bridge-deck-samples.csv, bridge-approaches.csv nearest deck) NOAA LiDAR deck samples, re-stationed onto the OSM line (county x/z not kept)",
            "approaches": a.approaches or None,
        },
        "profileCodes": {"D": "LiDAR bridge deck (class 17)", "G": "LiDAR ground (class 2)", "I": "interpolated across a gap", "E": "estimate: a deck the 2021 LiDAR lacks, set a clearance over the ground", "A": "approaches CSV", "L": "estimate (low-bridge profile): a short bridge the 2021 LiDAR has no deck on, laid flat at its approaches' height"},
        "schema": "packages/shared/src/world/miami/crossings.ts CrossingsData",
    }
    assign_controls(crossings, deck_rows)
    for c in crossings:
        for cw in c["carriageways"]:
            if cw["controls"]:
                err = max(abs(height_at(cw["profile"], s) - h) for s, h in cw["controls"])
                print(f"  controls {cw['id']:18s} {len(cw['controls']):3d} max err {err:.3f} m", file=sys.stderr)
    OUT.write_text(json.dumps(frame.unplace({"meta": meta, "crossings": crossings}, OUT), separators=(",", ":")) + "\n")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB)", file=sys.stderr)
    # What the game reads of it, against the shipped coast (sections, road heights, the seawall's gaps; F2 #1570).
    import crossings_bake
    crossings_bake.main()


if __name__ == "__main__":
    main()
