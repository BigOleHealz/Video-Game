"""Shared frame, areas and paths for the Miami data tools (docs/MIAMI-ISLAND.md sections 2, 3 and 6).

The packet frame: origin at Ocean Drive and 5th Street, projected to UTM zone 17N.
    local x = E - ORIGIN_E   (east)
    local z = ORIGIN_N - N   (south)
    world   = local + the origin of the segment holding local z (no rotation, no scale); one segment today, at
              MIAMI_ORIGIN
Every committed data file (assets/miami/, py/handfix.json, py/crossings-manifest.json) holds packet-local metres and
says so (`"frame": "packet-local"`, #1644). Only the generated game modules hold world metres: their generators read
the data through `load_placed`, which places it with `local_to_world`, so a move of the frame (or a cut segment) touches
SEGMENTS and the generators' output, never a data file.
pyproj applies no datum shift between WGS84, NAD83 (EPSG:26917) and NAD83(2011) (EPSG:6346) for this
transform, so the frame is plain UTM 17N. The real NAD83(2011)-to-WGS84 offset (about a metre) shows up as a
systematic shift between OSM footprints and LiDAR points; lidar.py measures it rather than assuming it.
"""
from __future__ import annotations

import json
import math
from decimal import Decimal
from pathlib import Path

from pyproj import Transformer

ORIGIN_LON_LAT = (-80.1319218209989, 25.7746580174803)
ORIGIN_E = 587042.3982486561
ORIGIN_N = 2851015.7623790684
# Ocean Drive and 5th Street in game world metres (MIAMI_ORIGIN in the spec; shared world/miami/frame.ts and
# tools/miami/src/data.ts repeat it and a test ties the three). North of the original map since 2026-12-11
# (docs/miami/ARCHITECTURE.md section 3): to move it again, change the three and run reframe.py, which re-runs the
# generators (the data is packet-local and doesn't move).
MIAMI_ORIGIN = (4500.0, -8188.0)

# The frame's segments (docs/miami/ARCHITECTURE.md section 3, "Cut segments"): each keeps a band of packet-local z,
# north (inclusive) to south (exclusive), None for open, and has its own world origin: world = local + origin. One
# segment today, the whole frame at MIAMI_ORIGIN; #1646 adds rows (each origin a whole number of 256 m tiles from
# MIAMI_ORIGIN in both axes). shared world/miami/frame.ts MIAMI_SEGMENTS repeats the table and a test ties them.
SEGMENTS = (
    {"id": "miami", "north": None, "south": None, "origin": MIAMI_ORIGIN},
)

# The pinned research packet (county-derived parts are cross-check only, never shipped).
PACKET_COMMIT = "7bc65fbefd09a31fcc61c169542a20e946df730a"
PACKET_DIR = "docs/miami-recreation/data"

ROOT = Path(__file__).resolve().parents[3]          # repo root
TOOL = Path(__file__).resolve().parents[1]          # tools/miami
CACHE = TOOL / ".cache"                              # downloads and intermediates, gitignored
OUT = ROOT / "assets" / "miami"                      # shipping data (clean sources only)
DOCS = ROOT / "docs" / "miami"

# Everything Miami may hold: the Miami sea (world x -3600..5360, z -10388..-4788) in local metres.
SEA_LOCAL = (-8100.0, -2200.0, 860.0, 3400.0)        # (xmin, zmin, xmax, zmax)

# Detail areas in local metres (xmin, zmin, xmax, zmax). Brickell/Downtown follow the packet's AOI box with a
# 100 m margin; South Beach runs from the bay west of West Avenue to past the sand, from 5th Street north to the
# Collins Canal (Dade Boulevard), ~300 m north of 17th Street; South Pointe is south of 5th to Government Cut.
AREAS = {
    "south-beach": (-1300.0, -2400.0, 900.0, 18.0),
    "south-pointe": (-900.0, 18.0, 900.0, 800.0),
    "brickell-downtown": (-7624.0, -2012.0, -4850.0, 3045.0),
}

_to_utm = Transformer.from_crs("EPSG:4326", "EPSG:26917", always_xy=True)
_to_lonlat = Transformer.from_crs("EPSG:26917", "EPSG:4326", always_xy=True)


def lonlat_to_local(lon, lat):
    """WGS84 lon/lat (scalars or numpy arrays) to local (x, z) metres."""
    e, n = _to_utm.transform(lon, lat)
    return e - ORIGIN_E, ORIGIN_N - n


def local_to_lonlat(x, z):
    return _to_lonlat.transform(x + ORIGIN_E, ORIGIN_N - z)


def utm_to_local(e, n):
    return e - ORIGIN_E, ORIGIN_N - n


def local_to_utm(x, z):
    return x + ORIGIN_E, ORIGIN_N - z


def segment_at(z):
    """The segment whose packet-local z band holds z, or None inside a cut (no world position: tools drop the point
    with a count)."""
    for s in SEGMENTS:
        if (s["north"] is None or z >= s["north"]) and (s["south"] is None or z < s["south"]):
            return s
    return None


def segment_at_world(z):
    """The segment whose band, placed, holds world z (None between segments)."""
    for s in SEGMENTS:
        oz = s["origin"][1]
        if (s["north"] is None or z >= s["north"] + oz) and (s["south"] is None or z < s["south"] + oz):
            return s
    return None


def _origin(s):
    """The segment's origin, whole numbers as ints, so `local + origin` keeps an int an int (as the world data was)."""
    return tuple(int(o) if float(o).is_integer() else o for o in s["origin"])


def local_to_world(x, z):
    """Packet-local to world metres, through the segment holding z (the frame's only placement; shared frame.ts
    miamiToWorld is the same)."""
    s = segment_at(z)
    if s is None:
        raise ValueError(f"local z {z} is inside a cut: no world position")
    ox, oz = _origin(s)
    return x + ox, z + oz


def world_to_local(x, z):
    s = segment_at_world(z)
    if s is None:
        raise ValueError(f"world z {z} is between segments")
    ox, oz = _origin(s)
    return x - ox, z - oz


CELL_M = 64


def origin_cell(s) -> tuple[int, int]:
    """The 64 m world cell holding a segment's origin. A packet-local cell (buildings.json `cell`) is the world cell minus
    this, as packet-local tiles are (places.json, ground.json): whole-tile moves change neither."""
    return math.floor(s["origin"][0] / CELL_M), math.floor(s["origin"][1] / CELL_M)


# ---------------------------------------------------------------- data files: packet-local, placed on read

# What a data file says its frame is (meta.frame, or a top-level `frame` in a file without meta; a test checks all).
FRAME = "packet-local"
# Which keys hold positions, per data file: tools/miami/frame-fields.json (tools/miami/src/data.ts reads it too).
FIELDS_FILE = Path(__file__).resolve().parents[1] / "frame-fields.json"


def packet_frame(**extra) -> dict:
    """The frame's definition, written beside `"frame": "packet-local"` as meta.packetFrame."""
    return {
        "origin": "Ocean Drive and 5th Street",
        "originLonLat": list(ORIGIN_LON_LAT),
        "originUtm17n": [ORIGIN_E, ORIGIN_N],
        "rule": "packet-local metres: x = UTM_E - originE (east), z = originN - UTM_N (south), UTM 17N; "
                "world = local + its segment's origin (tools/miami/py/frame.py SEGMENTS, shared world/miami/frame.ts)",
        **extra,
    }


def _fields():
    doc = json.loads(FIELDS_FILE.read_text("utf-8"))
    return ({ROOT / k: tuple(v) for k, v in doc["pairs"].items()}, {ROOT / k for k in doc["cells"]})


PLACED_FIELDS, CELL_FIELDS = _fields()


def fields_of(path) -> tuple[str, ...]:
    """The position keys of a data file (empty for one with none)."""
    return PLACED_FIELDS.get(Path(path).resolve(), ())


def is_pair(v) -> bool:
    return isinstance(v, list) and len(v) == 2 and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in v)


def pairs_in(doc, fields, into: list) -> list:
    """Every [x, z] list under one of `fields`, in document order (nested lists of them too, and the same keys inside
    dicts under them)."""
    def under(v):
        if is_pair(v):
            into.append(v)
        elif isinstance(v, list):
            for x in v:
                under(x)
        elif isinstance(v, dict):
            walk(v)

    def walk(d):
        if isinstance(d, dict):
            for k, v in d.items():
                if k in fields:
                    under(v)
                else:
                    walk(v)
        elif isinstance(d, list):
            for v in d:
                walk(v)

    walk(doc)
    return into


def cells_in(doc, into: list) -> list:
    """Every dict holding a `cell` pair (with its `owner` point beside it), in document order."""
    if isinstance(doc, dict):
        if is_pair(doc.get("cell")):
            into.append(doc)
        for v in doc.values():
            cells_in(v, into)
    elif isinstance(doc, list):
        for v in doc:
            cells_in(v, into)
    return into


def place(doc, path):
    """A packet-local data document, read from `path`, placed in the world in place (and returned): every position
    by its segment's origin (exact_sum), every 64 m cell by its segment's origin cell. What the generators read."""
    path = Path(path).resolve()
    if path in CELL_FIELDS:
        for d in cells_in(doc, []):
            s = segment_at(d["owner"][1]) if is_pair(d.get("owner")) else SEGMENTS[0]
            cx, cz = origin_cell(s)
            d["cell"] = [d["cell"][0] + cx, d["cell"][1] + cz]
    for p in pairs_in(doc, fields_of(path), []):
        p[0], p[1] = placed_pair(p[0], p[1])
    return doc


def placed_pair(x, z):
    """A packet-local point of a data file in world metres, exactly as the generators place it (exact_sum)."""
    s = segment_at(z)
    if s is None:
        raise ValueError(f"local z {z} is inside a cut: no world position")
    return exact_sum(x, s["origin"][0]), exact_sum(z, s["origin"][1])


def local_pair(x, z):
    """The inverse of placed_pair (exact_local), for writers that work in world metres."""
    s = segment_at_world(z)
    if s is None:
        raise ValueError(f"world z {z} is between segments")
    return exact_local(x, s["origin"][0]), exact_local(z, s["origin"][1])


def exact_sum(v, o):
    """v + o as written: the decimal sum of their texts, rounded once (a plain float add can land one ulp off when |v|
    is larger than the result, as west of the origin; the world floats the data held before #1644 are these)."""
    if isinstance(v, int) and float(o).is_integer():
        return v + int(o)
    return float(Decimal(repr(float(v))) + Decimal(repr(float(o))))


def exact_local(w, o):
    """World coordinate w less origin o, as the float whose decimal text is the exact difference of theirs (so the data
    written keeps every digit, and local + origin gives w back)."""
    if isinstance(w, int) and float(o).is_integer():
        return w - int(o)
    return float(Decimal(repr(float(w))) - Decimal(repr(float(o))))


def unplace(doc, path):
    """The inverse of `place` for writers that work in world metres: positions back to packet-local, in place."""
    path = Path(path).resolve()
    if path in CELL_FIELDS:
        for d in cells_in(doc, []):
            s = segment_at_world(d["owner"][1]) if is_pair(d.get("owner")) else SEGMENTS[0]
            cx, cz = origin_cell(s)
            d["cell"] = [d["cell"][0] - cx, d["cell"][1] - cz]
    for p in pairs_in(doc, fields_of(path), []):
        p[0], p[1] = local_pair(p[0], p[1])
    return doc


def frame_of(doc) -> str | None:
    """What a data document says its frame is."""
    meta = doc.get("meta") if isinstance(doc.get("meta"), dict) else doc
    return meta.get("frame") if isinstance(meta.get("frame"), str) else None


def require_local(doc, name: str) -> None:
    """Stops on a data file still in world metres (from a branch opened before #1644)."""
    if frame_of(doc) != FRAME:
        raise SystemExit(f"{name} is not packet-local: run `python3 reframe.py --to-local` first")


def load_placed(path):
    """A data file, its positions placed in the world (the generators' and checks' view of it)."""
    return place(json.loads(Path(path).read_text("utf-8")), path)


def sea_bbox_lonlat():
    """(west, south, east, north) of SEA_LOCAL, for bbox filters on lon/lat data."""
    xmin, zmin, xmax, zmax = SEA_LOCAL
    w, s = local_to_lonlat(xmin, zmax)
    e, n = local_to_lonlat(xmax, zmin)
    w2, n2 = local_to_lonlat(xmin, zmin)
    e2, s2 = local_to_lonlat(xmax, zmax)
    return min(w, w2), min(s, s2), max(e, e2), max(n, n2)


def packet_file(name: str) -> Path:
    """A packet file, read from the pinned commit into the cache (git must have the commit fetched)."""
    import subprocess

    dst = CACHE / "packet" / name
    if not dst.exists():
        dst.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "fetch", "-q", "origin", PACKET_COMMIT], cwd=ROOT, check=False)
        data = subprocess.run(
            ["git", "show", f"{PACKET_COMMIT}:{PACKET_DIR}/{name}"], cwd=ROOT, check=True, capture_output=True
        ).stdout
        dst.write_bytes(data)
    return dst


def check_packet_frame(doc: dict, name: str) -> dict:
    """The packet frame a research GeoJSON declares (metadata.coordinate_frame); stops unless it is this file's
    ORIGIN_E/ORIGIN_N in UTM 17N, so packet-local [x, z] means (E - ORIGIN_E, ORIGIN_N - N) here too (#1335 AC1;
    the handoff-2 README writes z without the "- N")."""
    fr = (doc.get("metadata") or {}).get("coordinate_frame")
    if not isinstance(fr, dict):
        raise SystemExit(f"{name}: no coordinate frame (metadata.coordinate_frame): refusing it")
    e, n = fr.get("utm_origin_easting_m"), fr.get("utm_origin_northing_m")
    if not isinstance(e, (int, float)) or not isinstance(n, (int, float)):
        raise SystemExit(f"{name}: the coordinate frame has no utm_origin_easting_m/utm_origin_northing_m: refusing it")
    if abs(e - ORIGIN_E) > 1e-6 or abs(n - ORIGIN_N) > 1e-6:
        raise SystemExit(f"{name}: frame origin {e}, {n} is not frame.py's {ORIGIN_E}, {ORIGIN_N}: refusing it")
    crs = str(fr.get("horizontal_crs") or "")
    if crs not in ("EPSG:26917", "EPSG:6346"):
        raise SystemExit(f"{name}: frame CRS {crs or 'unset'} is not UTM 17N: refusing it")
    return fr


def read_packet_collection(path) -> dict:
    """A research-packet GeoJSON in packet-local metres, frame-checked (check_packet_frame)."""
    import json

    path = Path(path)
    doc = json.loads(path.read_text("utf-8"))
    check_packet_frame(doc, str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path))
    return doc
