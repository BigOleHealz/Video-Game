"""Shared frame, areas and paths for the Miami data tools (docs/MIAMI-ISLAND.md sections 2, 3 and 6).

The packet frame: origin at Ocean Drive and 5th Street, projected to UTM zone 17N.
    local x = E - ORIGIN_E   (east)
    local z = ORIGIN_N - N   (south)
    world   = local + MIAMI_ORIGIN (no rotation, no scale)
pyproj applies no datum shift between WGS84, NAD83 (EPSG:26917) and NAD83(2011) (EPSG:6346) for this
transform, so the frame is plain UTM 17N. The real NAD83(2011)-to-WGS84 offset (about a metre) shows up as a
systematic shift between OSM footprints and LiDAR points; lidar.py measures it rather than assuming it.
"""
from __future__ import annotations

from pathlib import Path

from pyproj import Transformer

ORIGIN_LON_LAT = (-80.1319218209989, 25.7746580174803)
ORIGIN_E = 587042.3982486561
ORIGIN_N = 2851015.7623790684
# Ocean Drive and 5th Street in game world metres (MIAMI_ORIGIN in the spec; shared world/miami/frame.ts and
# tools/miami/src/data.ts repeat it and a test ties the three). North of the original map since 2026-12-11
# (docs/miami/ARCHITECTURE.md section 3): to move it again, change the three and run reframe.py.
MIAMI_ORIGIN = (4500.0, -8188.0)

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


def local_to_world(x, z):
    return x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]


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
