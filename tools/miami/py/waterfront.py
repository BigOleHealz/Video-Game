"""Miami's waterfront edges and structures (#1341; docs/MIAMI-ISLAND.md section 8, roadmap W0 data lane).

    python3 tools/miami/py/waterfront.py            # build assets/miami/waterfront.json
    python3 tools/miami/py/waterfront.py --check    # rebuild in memory and fail if the committed file differs

Every metre of NOAA CUSP shoreline (assets/miami/shoreline.json) inside the Miami sea gets a type and, where it is a
hard edge, a crest height in metres NAVD88 (never game y: `navd88ToGameY` applies at runtime). Output is packet-local
metres (x east, z south, origin Ocean Drive and 5th Street; world = local + MIAMI_ORIGIN), so a move of the origin
never touches it.

edges       The CUSP rings cut into typed edges. Each ring is walked in PIECE_M pieces and each piece is typed by the
            first rule that holds (TYPE ORDER below); runs of equal pieces become one edge (estimated runs are split
            every MAX_EDGE_M so a crest can vary along them). Plus every seawalls.json reach that is not on a CUSP ring
            (inner canals, charted 5c lines, the inboard caps behind Brickell Key's riprap), and the parts of the four
            Brickell Key 2023 hard-edge traces off both (the wall behind the east side's riprap), as
            `shorelineId: null` edges, so nothing Codex delivered is lost.
structures  Piers, groynes, breakwaters, docks, berths, the crane quay and marinas: OSM (landuse.json and the Codex
            handoff-2 island collections, deduplicated by OSM way), the 2023-imagery traces in those collections,
            PortMiami's berth edges (water/port.json) and the marina register (water/marinas.json).

TYPE ORDER (a CUSP piece takes the first that holds; "near" = within the tolerance and roughly parallel):
  1. a seawalls.json reach near it (MATCH_M): its type, crest and materials (typeBasis 'codex-survey': Codex's typed
     reaches from NOAA ENC/CUSP lines, 2023 imagery and published inspections, assets/miami/water/seawalls.json).
     The seven reaches crestAudit reclassified as non-walls arrive already retyped natural/riprap ('replacesParent').
  2. a small CUSP ring (under BRIDGE_PIER_M2) with a bridge street within BRIDGE_NEAR_M: bridge-pier, the whole
     ring (a pier or fender footprint; the crossings draw it, no edge to build) ('estimated').
  2b. a PortMiami berth edge near it (PORT_MATCH_M, the berth lines are +-26 m): quay ('codex-survey').
  3. a Brickell Key 2023 hard-edge trace (handoff-2) near it: seawall ('ortho-interpreted').
  4. an OSM breakwater line near it: breakwater; an OSM seawall or shore-wall line, or a wall/retaining wall line
     running along it: seawall ('osm-mapped').
  5. an OSM beach polygon within BEACH_M, or the Atlantic shore 5th-17th Street (within ATLANTIC_M of the 2023 imaged
     waterline in water/beach.json): beach ('osm-mapped', or 'estimated' for the waterline rule).
  6. an OSM wetland within WETLAND_M: mangrove ('estimated').
  7. land narrower than NARROW_M behind it (a jetty, a causeway or marina fill strip), except on Virginia Key and the
     bay's islets: riprap ('estimated').
  8. a building, street or path within HARD_NEAR_M on the land side, or on the fully built shores (URBAN_RINGS) an OSM
     land-use area (park, plaza...): seawall (quay on Dodge Island) ('estimated').
  9. otherwise natural ('estimated').
  Estimated types are confidence 'low'. The NOAA 2023 orthophoto was not interpreted here (approximations.md).

CREST ORDER for hard edges (seawall, bulkhead, quay; riprap, beach, natural, mangrove, breakwater and bridge-pier have no crest:
crestNavd88 null, crestBasis 'none'):
  1. the handoff-2 measured edge-top control (Miami River south bank, 1.081 m) on the edge: 'measured'.
  2. a Brickell Key permit-aligned cap strip on the edge's reach (seawalls.json controls): their median, 'measured'.
  3. the seawalls.json reach's own crest, measured or estimated, unless crestAudit marks it untrusted.
  4. a PortMiami berth's estimated crest (water/port.json): 'estimated'.
  5. on Brickell Key, the nearest of its 14 measured controls: 'estimated' (nearest control).
  6. a handoff-2 near-bank DEM ground control within CONTROL_M: 'dem-ground-control'.
  7. the shipped 2021 DEM (assets/miami/ground) median in a 2-6 m strip on the land side: 'estimated' (rule).
  8. the median of the trusted crests on the same CUSP ring (else of all): 'estimated' (rule).
Every estimate is listed in docs/miami/approximations.md ("Waterfront edges") and is #1343's to survey.

EDGE IDS: a Codex reach's edge is `sw-<seawalls.json id>` (`.k` when the CUSP splits it), a PortMiami berth's
`port-...`, a Brickell Key trace's `trace-<name>`; those stay put across rebuilds. Every other edge is
`c<CUSP record>-<rule>.<n>`, numbered along its ring: a change to the inputs or rules can renumber them, so #1343 should
key its survey on Codex reaches (or re-match by position).

Inputs on main only (no Codex refs needed): assets/miami/{shoreline,landuse,buildings,streets}.json,
assets/miami/water/{seawalls,port,marinas,beach}.json, assets/miami/ground/ground.{json,bin}, and the raw handoff-2
GeoJSON under docs/miami-recreation/handoff-2 (ground/seawalls.geojson, islands/*/features[-v2].geojson). Each GeoJSON
must carry its packet frame (metadata.coordinate_frame) with frame.py's origin, or the build stops. Only OSM (ODbL),
NOAA (CC0 / public domain) and Codex research values ship; no county geometry, URL or field name.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import statistics
import sys
import zlib
from collections import Counter, defaultdict

import numpy as np
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

import codex_sources as cs
import frame
from coast import ISLAND_NAMES

OUT = frame.OUT / "waterfront.json"
H2 = frame.ROOT / "docs" / "miami-recreation" / "handoff-2"
SEAWALLS_GEOJSON = H2 / "ground" / "seawalls.geojson"
# Newest collection per island on main (-v2 where Codex revised it).
ISLAND_FILES = [
    "brickell-key/features-v2.geojson", "dodge-island-portmiami/features.geojson", "fisher-island/features.geojson",
    "key-biscayne/features.geojson", "star-palm-hibiscus/features.geojson", "venetian-islands/features.geojson",
    "virginia-key/features.geojson", "watson-island/features-v2.geojson",
]

PIECE_M = 2.0            # the CUSP rings are typed in pieces this long (at most)
MATCH_M = 6.0            # a CUSP piece takes a seawalls.json reach (or an OSM line, a hard-edge trace) this close
PORT_MATCH_M = 30.0      # PortMiami's berth lines carry +-26 m
PARALLEL_COS = 0.5       # ... and only one running within 60 degrees of it
BEACH_M = 10.0           # an OSM beach polygon this close makes the shore beach
ATLANTIC_M = 40.0        # Miami Beach's shore this close to the 2023 imaged Atlantic waterline is beach
WETLAND_M = 10.0
HARD_NEAR_M = 15.0       # a building, street or path this close (land side) makes an untyped shore a wall
BRIDGE_PIER_M2 = 3000.0  # a CUSP ring smaller than this with a bridge over or beside it is a pier or fender footprint
BRIDGE_NEAR_M = 20.0
NARROW_M = 30.0          # land narrower than this behind an untyped shore is a fill strip (jetty, causeway): riprap
MIN_RUN_M = 6.0          # a shorter run between two runs of one kind joins them
MAX_EDGE_M = 100.0       # estimated runs are split this often
TRACE_NOTE_M = 20.0      # a Brickell Key edge this close to a 2023 hard-edge trace names it in its notes
OFF_SHORE_MIN_M = 4.0    # a seawalls.json reach's part off the CUSP shorter than this is not kept separately
CONTROL_M = 30.0         # a near-bank ground control stands in for an edge this close
TOP_CONTROL_M = 3.0      # the measured edge-top control belongs to the edge this close
PILOT_MAX_EDGE_M = 30.0  # ... which must be short: one reach, not a whole bank
PROMENADE_M = 25.0       # an edge whose midpoint is this close to a baywalk/riverwalk line carries it
STRIP_M = (2.0, 6.0)     # the DEM strip behind a wall (AC4)
LOW_CREST_M = 0.6        # a DEM strip median below this is no crest (crestAudit's untrusted threshold)
HIGH_CREST_M = 3.0       # ... nor above this (a bridge approach or fill behind the wall; Codex's highest cap is 2.7 m)
UNC_DEFAULT = 0.3        # nearest-control and ground-control estimates (AC4's default)
UNC_RULE = 0.45          # the DEM strip rule (Codex's +-0.45 m band for strip proxies)
UNC_RING = 0.6           # the ring median
ROUND = 2                # coordinates to 0.01 m

HARD = {"seawall", "bulkhead", "quay"}
SW_TYPE = {"vertical_seawall": "seawall", "bulkhead": "bulkhead", "riprap": "riprap", "quay": "quay",
           "beach": "beach", "natural": "natural", "mangrove": "mangrove"}
# Fully built shores (the mainland in the sea, Miami Beach, Brickell Key): an OSM land-use area (a park, a plaza...)
# behind an untyped shore makes it a wall too.
URBAN_RINGS = {"261455-1-1#0", "261455-1-1#1", "261455-1-2", "28815-1-1", "28615-1-1"}
# Natural shores: the narrow-strip rule (NARROW_M) does not apply (Virginia Key's spits and the bay's spoil islands).
NATURAL_RINGS = {"28613-1-1#0", "28613-1-1#1", "28613-1-1#2", "28613-1-1#3"}
# Places for the CUSP rings coast.py leaves unnamed (by record), checked on the plots.
RING_NAMES = {
    "261455-1-1#0": "Miami mainland (Downtown)",
    "261455-1-1#1": "Miami mainland (west of Downtown)",
    "261455-1-2": "Miami mainland (Brickell)",
    "28815-1-1": "Miami Beach",
    "28615-1-1": "Brickell Key",
    "28613-1-1#0": "Virginia Key", "28613-1-1#1": "Virginia Key", "28613-1-1#2": "Virginia Key", "28613-1-1#3": "Virginia Key",
}

SOURCES = [
    {"id": "noaa-cusp", "title": "NOAA National Geodetic Survey, Continually Updated Shoreline Product (East Florida)",
     "url": "https://www.fisheries.noaa.gov/inport/item/60812", "licence": "public domain (credit NOAA NGS)", "vintage": "2026-10-22"},
    {"id": "noaa-lidar-2021", "title": "2021 Miami-Dade ITD Lidar (NOAA Office for Coastal Management, dataset 10338)",
     "url": "https://www.fisheries.noaa.gov/inport/item/76028", "licence": "CC0-1.0", "vintage": "2021"},
    {"id": "noaa-dem-2021", "title": "2021 Miami-Dade 2 ft bare-earth DEM (4 m mosaics, assets/miami/ground)",
     "url": "https://www.fisheries.noaa.gov/inport/item/76039", "licence": "CC0-1.0", "vintage": "2021"},
    {"id": "noaa-ortho-2023", "title": "NOAA 2023 orthophoto (Brickell Key hard-edge traces and island traces by Codex)",
     "url": "https://www.fisheries.noaa.gov/inport/item/71599", "licence": "CC0-1.0", "vintage": "2023"},
    {"id": "osm-overture", "title": "OpenStreetMap via Overture Maps (landuse.json: piers, breakwaters, walls, beaches, marinas, wetlands; buildings.json, streets.json)",
     "url": "https://www.openstreetmap.org/copyright", "licence": "ODbL-1.0, © OpenStreetMap contributors", "vintage": "Overture 2026-11-18.0"},
    {"id": "osm-native", "title": "OpenStreetMap ways read natively by Codex handoff 2 (baywalk/riverwalk paths, island piers, groynes, breakwaters, marinas)",
     "url": "https://www.openstreetmap.org/copyright", "licence": "ODbL-1.0, © OpenStreetMap contributors", "vintage": "native OSM extract 2026-12-10"},
    {"id": "codex-seawalls", "title": "Codex research: typed seawall reaches, crests and controls (assets/miami/water/seawalls.json, handoffs 5c-7c)",
     "url": "assets/miami/water/seawalls.json", "licence": "project research over NOAA, OSM and published inspection/permit values", "vintage": "2026-12-11"},
    {"id": "codex-port", "title": "Codex research: PortMiami berth edges (assets/miami/water/port.json)",
     "url": "assets/miami/water/port.json", "licence": "project research (US public domain geometry)", "vintage": "2025-11-17 imagery"},
]


# ---------------------------------------------------------------- inputs

def load(path):
    return json.loads(path.read_text())


def check_frame(doc: dict, name: str) -> dict:
    """The packet frame a Codex GeoJSON declares; stops the build unless it is frame.py's (PKT-README-2)."""
    fr = (doc.get("metadata") or {}).get("coordinate_frame") or doc.get("frame")
    if not isinstance(fr, dict):
        raise SystemExit(f"{name}: no coordinate frame (metadata.coordinate_frame): refusing it")
    e, n = fr.get("utm_origin_easting_m"), fr.get("utm_origin_northing_m")
    if e is None or n is None or abs(e - frame.ORIGIN_E) > 1e-6 or abs(n - frame.ORIGIN_N) > 1e-6:
        raise SystemExit(f"{name}: frame origin {e}, {n} is not frame.py's {frame.ORIGIN_E}, {frame.ORIGIN_N}")
    if fr.get("horizontal_crs") not in ("EPSG:26917",):
        raise SystemExit(f"{name}: frame CRS {fr.get('horizontal_crs')} is not UTM 17N")
    return {"originE": e, "originN": n, "crs": fr["horizontal_crs"]}


def read_geojson(path) -> tuple[dict, dict]:
    raw = path.read_bytes()
    doc = json.loads(raw)
    rel = str(path.relative_to(frame.ROOT)) if path.is_relative_to(frame.ROOT) else str(path)
    fr = check_frame(doc, rel)
    return doc, {"path": rel, "sha256": hashlib.sha256(raw).hexdigest()[:16], "frame": fr}


def world_to_local(pts):
    ox, oz = frame.MIAMI_ORIGIN
    return [(x - ox, z - oz) for x, z in pts]


def require_frame(doc: dict, name: str) -> None:
    if doc["meta"]["frame"]["miamiOrigin"] != list(frame.MIAMI_ORIGIN):
        raise SystemExit(f"{name} is in another frame: run reframe.py first")


def osm_way(url: str | None) -> str | None:
    m = re.search(r"openstreetmap\.org/(way|node|relation)/(\d+)", url or "")
    return f"{m.group(1)[0]}{m.group(2)}" if m else None


class Dem:
    """The shipped 2021 bare-earth DEM (assets/miami/ground, #1338): 4 m samples, NAVD88, bilinear."""

    def __init__(self):
        idx = load(frame.OUT / "ground" / "ground.json")
        blob = (frame.OUT / "ground" / "ground.bin").read_bytes()
        m = idx["meta"]
        self.tile, self.step, self.side, scale = m["tileM"], m["stepM"], m["samplesPerSide"], m["scale"]
        self.otx = math.floor(frame.MIAMI_ORIGIN[0] / self.tile)
        self.otz = math.floor(frame.MIAMI_ORIGIN[1] / self.tile)
        self.tiles = {}
        for t in idx["tiles"]:
            data = zlib.decompress(blob[t["offset"]:t["offset"] + t["bytes"]], -15)
            self.tiles[(t["tx"], t["tz"])] = self._decode(data) * scale

    def _decode(self, data: bytes) -> np.ndarray:
        side = self.side
        q = np.zeros((side, side), dtype=np.int64)
        at = 0
        for j in range(side):
            for i in range(side):
                x, mul = 0, 1
                while True:
                    b = data[at]
                    at += 1
                    x += (b & 127) * mul
                    if b < 128:
                        break
                    mul *= 128
                r = -(x + 1) // 2 if x % 2 else x // 2
                if j == 0:
                    p = 0 if i == 0 else q[0, i - 1]
                elif i == 0:
                    p = q[j - 1, 0]
                else:
                    p = q[j, i - 1] + q[j - 1, i] - q[j - 1, i - 1]
                q[j, i] = r + p
        return q.astype(np.float64)

    def at(self, x: float, z: float) -> float | None:
        wx, wz = x + frame.MIAMI_ORIGIN[0], z + frame.MIAMI_ORIGIN[1]
        tx, tz = math.floor(wx / self.tile), math.floor(wz / self.tile)
        g = self.tiles.get((tx - self.otx, tz - self.otz))
        if g is None:
            return None
        fx, fz = (wx - tx * self.tile) / self.step, (wz - tz * self.tile) / self.step
        i, j = min(int(fx), self.side - 2), min(int(fz), self.side - 2)
        u, v = fx - i, fz - j
        a = g[j, i] * (1 - u) + g[j, i + 1] * u
        b = g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u
        return float(a * (1 - v) + b * v)


# ---------------------------------------------------------------- geometry helpers

def unit(dx: float, dz: float) -> tuple[float, float]:
    n = math.hypot(dx, dz)
    return (dx / n, dz / n) if n > 0 else (0.0, 0.0)


def direction_at(line: LineString, p: Point) -> tuple[float, float]:
    d = line.project(p)
    a = line.interpolate(max(0.0, d - 1.0))
    b = line.interpolate(min(line.length, d + 1.0))
    return unit(b.x - a.x, b.y - a.y)


def near_parallel(tree: STRtree, geoms: list, p: Point, d: tuple[float, float], tol: float, parallel: bool = True):
    """Index of the nearest geometry within tol of p (running roughly along d when `parallel`), else None."""
    best = None
    for k in tree.query(p.buffer(tol)):
        k = int(k)
        g = geoms[k]
        dist = g.distance(p)
        if dist > tol:
            continue
        if parallel:
            gd = direction_at(g, p) if g.geom_type == "LineString" else None
            if gd is not None and abs(gd[0] * d[0] + gd[1] * d[1]) < PARALLEL_COS:
                continue
        if best is None or (dist, k) < best:
            best = (dist, k)
    return None if best is None else best[1]


def rpt(p) -> list[float]:
    return [round(p[0], ROUND), round(p[1], ROUND)]


def poly_length(pts) -> float:
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def cut_line(pts: list, s0: float, s1: float) -> list:
    """The part of a polyline between arc lengths s0 and s1."""
    out, acc = [], 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        L = math.dist(a, b)
        if L == 0:
            continue
        lo, hi = acc, acc + L
        if hi >= s0 and lo <= s1:
            t0, t1 = max(0.0, (s0 - lo) / L), min(1.0, (s1 - lo) / L)
            pa = (a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0)
            pb = (a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1)
            if not out or math.dist(out[-1], pa) > 1e-9:
                out.append(pa)
            out.append(pb)
        acc = hi
    return out


# ---------------------------------------------------------------- the CUSP shore

def shore_runs(shore: dict):
    """Each ring's real shore as runs of segments: (ring index, closed?, [points]); and the artificial spans left out.

    Left out (they are not shoreline): segments on the Miami sea's walls (the box clip), seams two pieces of one CUSP
    record share, and the CUSP tile-clip chords (straight segments over 1 km with an end on the sea's wall).
    """
    xmin, zmin, xmax, zmax = frame.SEA_LOCAL
    on_wall = lambda p: (abs(p[0] - xmin) < 0.05 and "w") or (abs(p[0] - xmax) < 0.05 and "e") or \
        (abs(p[1] - zmin) < 0.05 and "n") or (abs(p[1] - zmax) < 0.05 and "s") or None
    rings = []
    seg_count = Counter()
    for it in shore["items"]:
        p = world_to_local(it["points"])
        rings.append(p)
        for k in range(len(p)):
            a, b = p[k], p[(k + 1) % len(p)]
            seg_count[tuple(sorted(((round(a[0], 2), round(a[1], 2)), (round(b[0], 2), round(b[1], 2)))))] += 1
    runs, excluded = [], []
    for ri, p in enumerate(rings):
        n = len(p)
        fake = []
        for k in range(n):
            a, b = p[k], p[(k + 1) % n]
            key = tuple(sorted(((round(a[0], 2), round(a[1], 2)), (round(b[0], 2), round(b[1], 2)))))
            wa, wb = on_wall(a), on_wall(b)
            kind = None
            if wa and wa == wb:
                kind = "sea-wall"
            elif seg_count[key] > 1:
                kind = "seam"
            elif math.dist(a, b) > 1000 and (wa or wb):
                kind = "tile-chord"
            fake.append(kind)
            if kind:
                excluded.append((ri, kind, math.dist(a, b)))
        if not any(fake):
            runs.append((ri, True, p + [p[0]]))
            continue
        # Start just after a fake segment so every run is contiguous.
        start = next(k for k in range(n) if fake[k]) + 1
        cur = None
        for j in range(n):
            k = (start + j) % n
            if fake[k]:
                if cur and len(cur) > 1:
                    runs.append((ri, False, cur))
                cur = None
                continue
            a, b = p[k], p[(k + 1) % n]
            if cur is None:
                cur = [a]
            cur.append(b)
        if cur and len(cur) > 1:
            runs.append((ri, False, cur))
    return rings, runs, excluded


def pieces_of(run_pts: list) -> list:
    """(a, b, ends_on_vertex) pieces of at most PIECE_M along a polyline."""
    out = []
    for i in range(len(run_pts) - 1):
        a, b = run_pts[i], run_pts[i + 1]
        L = math.dist(a, b)
        if L == 0:
            continue
        n = max(1, math.ceil(L / PIECE_M - 1e-9))
        for k in range(n):
            t0, t1 = k / n, (k + 1) / n
            pa = (a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0)
            pb = (a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1) if k < n - 1 else b
            out.append((pa if k else a, pb, k == n - 1))
    return out


# ---------------------------------------------------------------- build

def build() -> dict:
    shore = load(frame.OUT / "shoreline.json")
    landuse = load(frame.OUT / "landuse.json")
    buildings = load(frame.OUT / "buildings.json")
    streets = load(frame.OUT / "streets.json")
    for doc, name in ((shore, "shoreline.json"), (landuse, "landuse.json"), (buildings, "buildings.json"), (streets, "streets.json")):
        require_frame(doc, name)
    sea_doc = load(frame.OUT / "water" / "seawalls.json")
    port = load(frame.OUT / "water" / "port.json")
    marinas = load(frame.OUT / "water" / "marinas.json")
    beach = load(frame.OUT / "water" / "beach.json")
    h2, h2_in = read_geojson(SEAWALLS_GEOJSON)
    islands = []
    inputs = [h2_in]
    for rel in ISLAND_FILES:
        doc, info = read_geojson(H2 / "islands" / rel)
        islands.append((rel.split("/")[0], doc))
        inputs.append(info)
    for f in h2["features"]:
        if cs.is_county(json.dumps(f["properties"])):
            raise SystemExit(f"county-sourced feature in {SEAWALLS_GEOJSON.name}: {f['properties'].get('name')}")
    dem = Dem()
    sea_box = box(*frame.SEA_LOCAL)

    rings, runs, excluded = shore_runs(shore)
    ring_ids = [it["id"] for it in shore["items"]]
    ring_short = [i.removeprefix("cusp-20261022-") for i in ring_ids]
    ring_polys = [Polygon(p).buffer(0) for p in rings]
    ring_place = [RING_NAMES.get(s) or ISLAND_NAMES.get(s) for s in ring_short]

    # --- seawalls.json reaches
    audit = sea_doc["crestAudit"]
    nonwall = set(audit["reclassifiedNonWall"])
    untrusted = set(audit["untrustedLowCrestEdges"])
    segs = sea_doc["segments"]
    for s in segs:
        if s["ref"] in nonwall or s["id"] in nonwall:
            raise SystemExit(f"{s['id']}: a reclassified non-wall is still in seawalls.json")
        if s.get("scope") == "replacesParent" and SW_TYPE[s["type"]] in HARD:
            raise SystemExit(f"{s['id']}: a non-wall revision typed as a wall")
    match_segs = [s for s in segs if s.get("scope") != "inboard"]          # inboard caps sit behind riprap, off the toe
    match_geoms = [LineString(s["pts"]) for s in match_segs]
    match_tree = STRtree(match_geoms)

    # --- PortMiami berths, Brickell Key traces, OSM lines and polygons
    berths = [f for f in port["features"] if f["kind"] == "berth_edge" and f.get("assetStatus") != "planned"]
    berth_geoms = [LineString(f["pts"]) for f in berths]
    berth_tree = STRtree(berth_geoms)
    bk_traces = [f for f in h2["features"] if f["properties"]["kind"] == "hard_edge_candidate"]
    trace_geoms = [LineString(f["geometry"]["coordinates"]) for f in bk_traces]
    trace_tree = STRtree(trace_geoms)

    def lu_lines(classes):
        out = []
        for it in landuse["items"]:
            if it.get("class") in classes and "points" in it:
                out.append((it["osm"], it.get("class"), LineString(world_to_local(it["points"]))))
            elif it.get("class") in classes and "outline" in it:
                out.append((it["osm"], it.get("class"), LineString(world_to_local(it["outline"] + it["outline"][:1]))))
        return out

    breakwater_lines = lu_lines({"breakwater"})
    for name, doc in islands:
        for f in doc["features"]:
            if f["properties"].get("kind") == "breakwater" and f["geometry"]["type"] == "LineString":
                breakwater_lines.append((osm_way(f["properties"].get("geometry_source_url")), "breakwater", LineString(f["geometry"]["coordinates"])))
    wall_osm = [("w" + re.sub(r"\D", "", f["properties"]["source_url"]), "seawall", LineString(f["geometry"]["coordinates"]))
                for f in h2["features"] if f["properties"]["kind"] == "seawall"]
    for name, doc in islands:
        for f in doc["features"]:
            if f["properties"].get("kind") == "shore_wall_candidate":
                wall_osm.append((osm_way(f["properties"].get("geometry_source_url")), "shore_wall_candidate", LineString(f["geometry"]["coordinates"])))
    wall_osm += lu_lines({"wall", "retaining_wall"})
    bw_geoms = [g for _, _, g in breakwater_lines]
    wall_geoms = [g for _, _, g in wall_osm]
    bw_tree, wall_tree = STRtree(bw_geoms), STRtree(wall_geoms)

    beach_polys = []
    for it in landuse["items"]:
        if it.get("class") == "beach" and "outline" in it:
            beach_polys.append((it["osm"], Polygon(world_to_local(it["outline"])).buffer(0)))
    for name, doc in islands:
        for f in doc["features"]:
            if f["properties"].get("kind") == "beach" and f["geometry"]["type"] == "Polygon":
                beach_polys.append((osm_way(f["properties"].get("geometry_source_url")), Polygon(f["geometry"]["coordinates"][0]).buffer(0)))
    beach_tree = STRtree([g for _, g in beach_polys])
    waterline = next(LineString(l["pts"]) for l in beach["lines"] if l["kind"] == "as_imaged_waterline")
    wet = [Polygon(world_to_local(it["outline"])).buffer(0) for it in landuse["items"] if it.get("class") == "wetland" and "outline" in it]
    wet_u = unary_union(wet) if wet else None

    bridges = [LineString(world_to_local(st["points"])) for st in streets["items"] if st.get("bridge")]
    bridge_tree = STRtree(bridges)
    pier_rings = set()
    for ri, poly in enumerate(ring_polys):
        if poly.area < BRIDGE_PIER_M2 and any(bridges[int(k)].distance(poly) <= BRIDGE_NEAR_M for k in bridge_tree.query(poly.buffer(BRIDGE_NEAR_M))):
            pier_rings.add(ri)
    areas = [Polygon(world_to_local(it["outline"])).buffer(0) for it in landuse["items"] if it.get("type") == "land_use" and "outline" in it]
    area_tree = STRtree(areas)
    urban = {ring_short.index(r) for r in URBAN_RINGS}
    natural_rings = {ring_short.index(r) for r in NATURAL_RINGS}
    # OSM footprints only: #1337's LiDAR traces (low-confidence shapes, sheds and pier heads among them) don't type a shore.
    hard_geoms = [Polygon(world_to_local(b["outline"])).buffer(0) for b in buildings["items"]
                  if b.get("footprintSource") != "lidar-trace"]
    hard_geoms += [LineString(world_to_local(s["points"])) for s in streets["items"] if not s.get("bridge")]
    hard_tree = STRtree(hard_geoms)
    dodge = ring_short.index("28699-1-1")

    # --- type every CUSP piece
    def classify(ri: int, a, b):
        m = Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        d = unit(b[0] - a[0], b[1] - a[1])
        k = near_parallel(match_tree, match_geoms, m, d, MATCH_M)
        if k is not None:
            return ("sw", match_segs[k]["id"])
        if ri in pier_rings:
            return ("est", "bridge-pier")
        if ri == dodge:
            k = near_parallel(berth_tree, berth_geoms, m, d, PORT_MATCH_M)
            if k is not None:
                return ("port", berths[k]["id"])
        k = near_parallel(trace_tree, trace_geoms, m, d, MATCH_M)
        if k is not None:
            return ("trace", str(k))
        k = near_parallel(bw_tree, bw_geoms, m, d, MATCH_M, parallel=False)
        if k is not None:
            return ("osm-breakwater", breakwater_lines[k][0])
        k = near_parallel(wall_tree, wall_geoms, m, d, MATCH_M)
        if k is not None:
            return ("osm-wall", wall_osm[k][0])
        for k in beach_tree.query(m.buffer(BEACH_M)):
            if beach_polys[int(k)][1].distance(m) <= BEACH_M:
                return ("osm-beach", beach_polys[int(k)][0])
        if ring_short[ri] == "28815-1-1" and waterline.distance(m) <= ATLANTIC_M:
            return ("atlantic", "beach")
        if wet_u is not None and wet_u.distance(m) <= WETLAND_M:
            return ("est", "mangrove")
        # Land side: the ring polygon holds a point a metre in on one side.
        nx, nz = -d[1], d[0]
        side = 1.0 if ring_polys[ri].contains(Point(m.x + nx, m.y + nz)) else -1.0
        if ri not in natural_rings and ring_polys[ri].area >= BRIDGE_PIER_M2:
            if any(not ring_polys[ri].contains(Point(m.x + side * nx * t, m.y + side * nz * t)) for t in (5.0, 10.0, 15.0, 20.0, 25.0, NARROW_M)):
                return ("est", "riprap")
        probe = LineString([(m.x, m.y), (m.x + side * nx * HARD_NEAR_M, m.y + side * nz * HARD_NEAR_M)]).buffer(HARD_NEAR_M * 0.5)
        for k in hard_tree.query(probe):
            if hard_geoms[int(k)].distance(m) <= HARD_NEAR_M and hard_geoms[int(k)].intersects(probe):
                return ("est", "quay" if ri == dodge else "seawall")
        if ri in urban:
            for k in area_tree.query(probe):
                if areas[int(k)].intersects(probe):
                    return ("est", "seawall")
        return ("est", "natural")

    ring_runs = []   # (ri, closed, [(a, b, vertex_end, key)])
    for ri, closed, pts in runs:
        ps = [(a, b, v, classify(ri, a, b)) for a, b, v in pieces_of(pts)]
        ring_runs.append((ri, closed, ps))

    # --- merge pieces into runs of one key (short interruptions absorbed)
    def groups_of(ps, closed):
        gs = []
        for a, b, v, key in ps:
            L = math.dist(a, b)
            if gs and gs[-1]["key"] == key:
                gs[-1]["ps"].append((a, b, v))
                gs[-1]["len"] += L
            else:
                gs.append({"key": key, "ps": [(a, b, v)], "len": L})
        if closed and len(gs) > 1 and gs[0]["key"] == gs[-1]["key"]:
            last = gs.pop()
            gs[0]["ps"] = last["ps"] + gs[0]["ps"]
            gs[0]["len"] += last["len"]
        return gs

    def smooth(ps, closed):
        for _ in range(4):
            gs = groups_of(ps, closed)
            changed = False
            n = len(gs)
            if n < 3:
                break
            for gi, g in enumerate(gs):
                if g["len"] >= MIN_RUN_M:
                    continue
                if not closed and (gi == 0 or gi == n - 1):
                    continue
                prev, nxt = gs[(gi - 1) % n], gs[(gi + 1) % n]
                if prev["key"] == nxt["key"] and prev is not g:
                    g["key"] = prev["key"]
                    changed = True
            if not changed:
                break
            ps = [(a, b, v, g["key"]) for g in gs for a, b, v in g["ps"]]
        return groups_of(ps, closed)

    def group_points(g):
        pts = [g["ps"][0][0]]
        for i, (a, b, v) in enumerate(g["ps"]):
            if v or i == len(g["ps"]) - 1:
                pts.append(b)
        return pts

    seg_by_id = {s["id"]: s for s in segs}
    berth_by_id = {f["id"]: f for f in berths}
    raw_edges = []      # (ri | None, key, pts)
    for ri, closed, ps in ring_runs:
        for g in smooth(ps, closed):
            raw_edges.append((ri, g["key"], group_points(g)))

    # --- seawalls.json reaches (or parts) off the CUSP shore: kept as shorelineId null edges
    on_cusp = defaultdict(list)
    for ri, key, pts in raw_edges:
        if key[0] == "sw":
            on_cusp[key[1]].append(LineString(pts))
    for s in segs:
        line = LineString(s["pts"])
        mine = unary_union(on_cusp.get(s["id"], [])) if on_cusp.get(s["id"]) else None
        if s.get("scope") == "inboard" or mine is None:
            raw_edges.append((None, ("sw", s["id"]), [tuple(p) for p in s["pts"]]))
            continue
        L = line.length
        n = max(2, math.ceil(L / 1.0))
        flags = [mine.distance(line.interpolate(L * (k + 0.5) / n)) > MATCH_M + 1.0 for k in range(n)]
        k = 0
        while k < n:
            if not flags[k]:
                k += 1
                continue
            j = k
            while j < n and flags[j]:
                j += 1
            s0, s1 = L * k / n, L * j / n
            if s1 - s0 >= OFF_SHORE_MIN_M:
                raw_edges.append((None, ("sw", s["id"]), cut_line([tuple(p) for p in s["pts"]], s0, s1)))
            k = j

    # --- the Brickell Key 2023 hard-edge traces where they run off both the CUSP and every Codex reach (the wall behind
    # the riprap toe on the east side): seawall edges of their own, 'ortho-interpreted' (AC6)
    all_sw = unary_union([LineString(s["pts"]) for s in segs])
    bk_ring = LineString(rings[ring_short.index("28615-1-1")] + rings[ring_short.index("28615-1-1")][:1])
    for k, g in enumerate(trace_geoms):
        L = g.length
        n = max(2, math.ceil(L / 1.0))
        flags = [min(all_sw.distance(q := g.interpolate(L * (i + 0.5) / n)), bk_ring.distance(q)) > MATCH_M for i in range(n)]
        i = 0
        while i < n:
            if not flags[i]:
                i += 1
                continue
            j = i
            while j < n and flags[j]:
                j += 1
            if L * (j - i) / n >= OFF_SHORE_MIN_M:
                raw_edges.append((None, ("trace", str(k)), cut_line(list(g.coords), L * i / n, L * j / n)))
            i = j

    # --- off-shore edges are clipped to the Miami sea (a few Venetian reaches run north past its wall)
    clipped_off = 0.0
    kept = []
    for ri, key, pts in raw_edges:
        if ri is not None or sea_box.contains(g := LineString(pts)):
            kept.append((ri, key, pts))
            continue
        inside = g.intersection(sea_box)
        clipped_off += g.length - inside.length
        for part in getattr(inside, "geoms", [inside]):
            if part.geom_type == "LineString" and part.length >= OFF_SHORE_MIN_M:
                kept.append((ri, key, list(part.coords)))
    raw_edges = kept

    # --- split long estimated runs; name edges
    edges = []
    counters = Counter()
    for ri, key, pts in raw_edges:
        L = poly_length(pts)
        parts = [pts]
        if key[0] in ("est", "atlantic", "osm-beach", "osm-wall") and L > MAX_EDGE_M:
            n = math.ceil(L / MAX_EDGE_M)
            parts = [cut_line(pts, L * i / n, L * (i + 1) / n) for i in range(n)]
        for part in parts:
            if len(part) < 2 or poly_length(part) <= 0.0:
                continue
            if key[0] == "sw":
                base = f"sw-{key[1]}"
            elif key[0] == "port":
                base = key[1]
            elif ri is None:
                base = "trace-" + re.sub(r"[^a-z0-9]+", "-", bk_traces[int(key[1])]["properties"]["name"].lower()).strip("-")
            else:
                base = f"c{ring_short[ri]}-{key[0]}"
            counters[base] += 1
            edges.append({"ri": ri, "key": key, "pts": part, "base": base, "n": counters[base]})
    for e in edges:
        e["id"] = e["base"] if counters[e["base"]] == 1 else f"{e['base']}.{e['n']}"

    # --- type and crest each edge
    controls = sea_doc["controls"]
    strips_by_edge = defaultdict(list)
    for c in controls:
        if c.get("edge"):
            strips_by_edge[c["edge"]].append(c)
    top = next(f for f in h2["features"] if f["properties"]["kind"] == "edge_top_control")
    top_line = LineString(top["geometry"]["coordinates"])
    ground_controls = [f for f in h2["features"] if f["properties"]["kind"] == "near_bank_ground_control"]
    bk = ring_short.index("28615-1-1")
    promenades = [f for f in h2["features"] if f["properties"]["kind"] in ("baywalk", "riverwalk")]
    trace_names = [f["properties"]["name"] for f in bk_traces]

    out = []
    pilot_hits = []
    for e in edges:
        ri, (src, ref), pts = e["ri"], e["key"], e["pts"]
        line = LineString(pts)
        seg = seg_by_id.get(ref) if src == "sw" else None
        notes = []
        face = cap = railing = None
        if seg is not None:
            typ, tbasis, conf = SW_TYPE[seg["type"]], "codex-survey", seg["confidence"]
            face, cap, railing = seg.get("faceMaterial"), seg.get("capMaterial"), seg.get("railing")
            if seg.get("scope") == "inboard":
                notes.append("Wall cap inboard of a charted riprap toe (the toe is its own edge on the shore).")
            if seg.get("scope") == "replacesParent":
                notes.append("Reclassified non-wall (crestAudit 2026-12-11): no wall here.")
            if ri is None and seg.get("scope") != "inboard":
                notes.append("Codex reach off the CUSP shoreline (inner canal or charted line).")
        elif src == "port":
            typ, tbasis, conf = "quay", "codex-survey", "med"
            notes.append(f"PortMiami {berth_by_id[ref]['name']} (+-26 m line, water/port.json).")
        elif src == "trace":
            typ, tbasis, conf = "seawall", "ortho-interpreted", "med"
            notes.append(f"2023 hard-edge trace: {trace_names[int(ref)]}" + (" (the wall behind the shore, off the CUSP line)." if ri is None else "."))
        elif src == "osm-breakwater":
            typ, tbasis, conf = "breakwater", "osm-mapped", "med"
        elif src == "osm-wall":
            typ, tbasis, conf = "seawall", "osm-mapped", "low"
            notes.append(f"OSM wall line {ref} along the shore; hard edge not verified.")
        elif src == "osm-beach":
            typ, tbasis, conf = "beach", "osm-mapped", "med"
        elif src == "atlantic":
            typ, tbasis, conf = "beach", "estimated", "med"
            notes.append("Atlantic shore 5th-17th Street (2023 imaged waterline, water/beach.json).")
        else:
            typ, tbasis, conf = ref, "estimated", "low"
            if typ in HARD:
                notes.append("Hard edge assumed: a building, street, path or (on a built shore) a land-use area within 15 m behind it.")
            elif typ == "riprap":
                notes.append("Narrow fill strip (under 30 m of land behind it: jetty, causeway or marina arm): rock armour assumed.")
            elif typ == "bridge-pier":
                notes.append("A bridge pier or fender footprint in the CUSP shoreline: the crossings draw it, no edge to build.")
        # traces that coincide with a typed edge are noted
        if src != "trace" and ri == bk:
            for k, g in enumerate(trace_geoms):
                d = g.distance(line.interpolate(0.5, normalized=True))
                if d <= TRACE_NOTE_M:
                    notes.append(f"2023 hard-edge trace: {trace_names[k]}" + (f", {d:.0f} m behind." if d > MATCH_M else "."))
                    break

        crest = unc = None
        cbasis, csrc = "none", None
        if typ not in HARD and seg is not None and strips_by_edge.get(seg["ref"]):
            cs_ = strips_by_edge[seg["ref"]]
            notes.append(f"Wall cap behind this {typ}: {len(cs_)} permit-aligned cap strips, median "
                         f"{statistics.median(c['crest'] for c in cs_):.3f} m NAVD88 (seawalls.json controls).")
        if typ in HARD:
            if top_line.distance(line) <= TOP_CONTROL_M:
                if line.length > PILOT_MAX_EDGE_M:
                    raise SystemExit(f"{e['id']}: the measured edge-top control's edge is {line.length:.1f} m long")
                p = top["properties"]
                crest, cbasis, csrc, unc = p["wall_top_m_navd88"], "measured", "h2-edge-top-control", 0.1
                notes.append(f"Measured 2021 LiDAR edge top (2 m strip, {p['point_count']} returns, p05 {p['p05_m_navd88']:.3f} / "
                             f"p95 {p['p95_m_navd88']:.3f} m NAVD88), carried along this reach.")
                pilot_hits.append(e["id"])
            elif seg is not None and strips_by_edge.get(seg["ref"]):
                cs_ = strips_by_edge[seg["ref"]]
                crest = round(statistics.median(c["crest"] for c in cs_), 3)
                cbasis, csrc, unc = "measured", "control:" + ",".join(c["id"] for c in cs_), max(c.get("uncertaintyM", 0.2) for c in cs_)
                notes.append(f"Median of {len(cs_)} permit-aligned cap strips on this reach.")
            elif seg is not None and seg.get("crest") is not None and not seg.get("untrustedCrest") and seg["ref"] not in untrusted:
                crest, cbasis, csrc, unc = seg["crest"], seg["crestBasis"], f"seawalls:{seg['id']}", seg.get("uncertaintyM")
                if seg.get("crestP05") is not None:
                    notes.append(f"Crest p05 {seg['crestP05']:.3f} / p95 {seg['crestP95']:.3f} m NAVD88 ({seg.get('surveyYear')}).")
            elif src == "port" and berth_by_id[ref].get("crestNavd88") is not None:
                b_ = berth_by_id[ref]
                crest, cbasis, csrc, unc = b_["crestNavd88"], "estimated", f"port:{ref}", b_.get("crestUncertaintyM")
            if crest is None:
                if seg is not None and (seg.get("untrustedCrest") or seg["ref"] in untrusted):
                    notes.append("Inherited low crest withdrawn (crestAudit untrustedLowCrestEdges).")
                mid = line.interpolate(0.5, normalized=True)
                if ri == bk or src == "trace" or (seg is not None and seg["area"] == "brickell-key"):
                    c = min(controls, key=lambda c: (math.dist((c["x"], c["z"]), (mid.x, mid.y)), c["id"]))
                    crest, cbasis, csrc, unc = c["crest"], "estimated", f"nearest-control:{c['id']}", UNC_DEFAULT
                    notes.append(f"Nearest Brickell Key control, {math.dist((c['x'], c['z']), (mid.x, mid.y)):.0f} m away.")
                else:
                    gc = [(line.distance(Point(f["geometry"]["coordinates"])), f["properties"]["name"], f) for f in ground_controls]
                    gc = [g for g in gc if g[0] <= CONTROL_M]
                    if gc:
                        g = min(gc, key=lambda g: (g[0], g[1]))
                        crest, cbasis, csrc, unc = g[2]["properties"]["near_bank_ground_m_navd88"], "dem-ground-control", f"ground-control:{g[1]}", UNC_DEFAULT
                        notes.append(f"Near-bank DEM ground {g[0]:.0f} m away stands in for the crest.")
            if crest is None:
                v = strip_median(dem, line, ring_polys[ri] if ri is not None else None)
                if v is not None:
                    crest, cbasis, csrc, unc = round(v, 2), "estimated", "rule:dem-strip-2-6m", UNC_RULE
        e.update(typ=typ, tbasis=tbasis, conf=conf, crest=crest, cbasis=cbasis, csrc=csrc, unc=unc, notes=notes,
                 face=face, cap=cap, railing=railing)
        out.append(e)
    if len(pilot_hits) != 1:
        raise SystemExit(f"the measured edge-top control fell on {pilot_hits}, not one edge")

    # rule 8: the ring's trusted crests (else everyone's)
    by_ring = defaultdict(list)
    for e in out:
        if e["crest"] is not None and e["cbasis"] in ("measured", "estimated") and not (e["csrc"] or "").startswith("rule"):
            by_ring[e["ri"]].append(e["crest"])
    everyone = [c for v in by_ring.values() for c in v]
    for e in out:
        if e["typ"] in HARD and e["crest"] is None:
            pool = by_ring.get(e["ri"]) or everyone
            e["crest"], e["cbasis"], e["unc"] = round(statistics.median(pool), 2), "estimated", UNC_RING
            e["csrc"] = "rule:ring-median" if by_ring.get(e["ri"]) else "rule:all-median"
            e["notes"].append("No usable DEM ground behind it (water, or a ramp or fill above 3 m): the median crest of its shore stands in.")

    # --- promenades
    prom_lines = [(LineString(f["geometry"]["coordinates"]), f["properties"], osm_way(f["properties"]["source_url"])) for f in promenades]
    for e in out:
        mid = LineString(e["pts"]).interpolate(0.5, normalized=True)
        best = None
        for k, (g, p, osm) in enumerate(prom_lines):
            d = g.distance(mid)
            if d <= PROMENADE_M and (best is None or (d, k) < best[:2]):
                best = (d, k)
        e["prom"] = None
        if best is not None:
            g, p, osm = prom_lines[best[1]]
            e["prom"] = {"name": p["name"], "kind": p["kind"], "osm": osm, "surface": p.get("surface"),
                         "widthM": p.get("width_m"), "widthBasis": p.get("width_basis")}

    # --- edges out, in a fixed order: CUSP rings in file order along each ring, then the off-shore reaches by id
    edges_out = []
    for e in out:
        edges_out.append({
            "id": e["id"],
            "shorelineId": ring_ids[e["ri"]] if e["ri"] is not None else None,
            "place": ring_place[e["ri"]] if e["ri"] is not None else None,
            "area": seg_by_id[e["key"][1]]["area"] if e["key"][0] == "sw" else None,
            "points": [rpt(p) for p in e["pts"]],
            "lengthM": round(poly_length(e["pts"]), 2),
            "type": e["typ"],
            "typeBasis": e["tbasis"],
            "source": e["key"][1] if e["key"][0] in ("sw", "port", "osm-breakwater", "osm-wall", "osm-beach") else None,
            "crestNavd88": e["crest"],
            "crestBasis": e["cbasis"],
            "crestSource": e["csrc"],
            "crestUncertaintyM": e["unc"],
            "faceMaterial": e["face"],
            "capMaterial": e["cap"],
            "railing": e["railing"],
            "promenade": e["prom"],
            "confidence": e["conf"],
            "notes": " ".join(e["notes"]) or None,
        })
    ids = [e["id"] for e in edges_out]
    if len(set(ids)) != len(ids):
        raise SystemExit("duplicate edge ids")

    structures, outside = build_structures(landuse, islands, port, marinas, sea_box, rings, ring_place)

    # --- coverage
    total = sum(LineString(r + r[:1]).length for r in rings)
    ex_len = Counter()
    for ri, kind, L in excluded:
        ex_len[kind] += L
    on_shore = [e for e in edges_out if e["shorelineId"]]
    typed = sum(e["lengthM"] for e in on_shore)
    by_basis = Counter()
    by_type = Counter()
    crest_by = Counter()
    for e in on_shore:
        by_basis[e["typeBasis"]] += e["lengthM"]
        by_type[e["type"]] += e["lengthM"]
        if e["type"] in HARD:
            crest_by[e["crestBasis"] + ("" if e["crestBasis"] != "estimated" else ":" + (e["crestSource"] or "").split(":")[0])] += e["lengthM"]
    r1 = lambda c: {k: round(v, 1) for k, v in sorted(c.items())}
    coverage = {
        "cuspRingLengthM": round(total, 1),
        "artificialM": r1(ex_len),
        "shoreM": round(total - sum(ex_len.values()), 1),
        "typedM": round(typed, 1),
        "byTypeBasisM": r1(by_basis),
        "byTypeM": r1(by_type),
        "hardCrestByBasisM": r1(crest_by),
        "offShoreEdges": sum(1 for e in edges_out if not e["shorelineId"]),
        "offShoreM": round(sum(e["lengthM"] for e in edges_out if not e["shorelineId"]), 1),
        "offShoreOutsideSeaM": round(clipped_off, 1),
    }
    return {
        "meta": {
            "generator": "tools/miami/py/waterfront.py",
            "sources": SOURCES,
            "inputs": inputs,
            "frame": {"units": "metres", "coords": "packet-local (world = local + MIAMI_ORIGIN); x east, z south",
                      "local": "x = E - ORIGIN_E, z = ORIGIN_N - N, UTM 17N (EPSG:26917)",
                      "originLonLat": list(frame.ORIGIN_LON_LAT), "originE": frame.ORIGIN_E, "originN": frame.ORIGIN_N},
            "heights": "metres NAVD88 (GEOID18); game y = navd88ToGameY(value) at runtime, never stored. null = no crest "
                       "(crestBasis 'none': riprap, beach, natural, mangrove, breakwater) or not known.",
            "rules": {
                "pieceM": PIECE_M, "matchM": MATCH_M, "portMatchM": PORT_MATCH_M, "beachM": BEACH_M, "atlanticM": ATLANTIC_M,
                "wetlandM": WETLAND_M, "hardNearM": HARD_NEAR_M, "minRunM": MIN_RUN_M, "maxEdgeM": MAX_EDGE_M,
                "controlM": CONTROL_M, "promenadeM": PROMENADE_M, "demStripM": list(STRIP_M),
                "typeBasis": "codex-survey: a typed Codex reach (water/seawalls.json, water/port.json) lies on it; osm-mapped: an "
                             "OSM breakwater, wall, seawall or beach; ortho-interpreted: a 2023 orthophoto trace (Codex); estimated: "
                             "a rule in waterfront.py (confidence low)",
                "crestBasis": "measured: a LiDAR cap or edge-top measurement on the edge; estimated: a LiDAR strip proxy (Codex), a "
                              "PortMiami berth estimate, the nearest Brickell Key control, the DEM strip rule or the ring median "
                              "(crestSource says which); dem-ground-control: a near-bank DEM ground point within 30 m; none: no wall top",
                "artificial": "CUSP segments on the Miami sea's walls, seams shared by two pieces of one record and tile-clip chords "
                              "(over 1 km, ending on a wall) are not shoreline: left out of the edges and of shoreM",
            },
            "coverage": coverage,
            "structuresOutsideSea": outside,
            "counts": {"edges": len(edges_out), "structures": len(structures),
                       "edgesByType": dict(sorted(Counter(e["type"] for e in edges_out).items())),
                       "structuresByKind": dict(sorted(Counter(s["kind"] for s in structures).items()))},
            "note": "Typed edges for every metre of CUSP shoreline in the Miami sea, plus the Codex reaches off it. Estimated crests "
                    "and types are listed in docs/miami/approximations.md (Waterfront edges); #1343 replaces crestNavd88 in place.",
        },
        "edges": edges_out,
        "structures": structures,
    }


def strip_median(dem: Dem, line: LineString, poly: Polygon | None) -> float | None:
    """Median 2021 DEM ground in the 2-6 m strip behind an edge (the land side), every 4 m along it; None when it is all
    water, below LOW_CREST_M or above HIGH_CREST_M."""
    vals = []
    L = line.length
    n = max(1, math.ceil(L / 4.0))
    for k in range(n):
        s = L * (k + 0.5) / n
        p = line.interpolate(s)
        d = direction_at(line, p)
        nx, nz = -d[1], d[0]
        side = 1.0
        if poly is not None and not poly.contains(Point(p.x + nx, p.y + nz)):
            side = -1.0
        for off in np.arange(STRIP_M[0], STRIP_M[1] + 0.01, 1.0):
            v = dem.at(p.x + side * nx * off, p.y + side * nz * off)
            if v is not None and v > -0.2:
                vals.append(v)
    if not vals:
        return None
    v = float(np.median(vals))
    return v if LOW_CREST_M <= v <= HIGH_CREST_M else None


def build_structures(landuse, islands, port, marinas, sea_box, rings, ring_place):
    """Piers, groynes, breakwaters, docks, berths, the crane quay and marinas."""
    named = [k for k, p in enumerate(ring_place) if p]
    ring_polys = [Polygon(rings[k]).buffer(0) for k in named]
    ring_tree = STRtree(ring_polys)

    def place_of(g) -> str | None:
        """The nearest named CUSP land."""
        c = g.representative_point() if g.geom_type == "Polygon" else g.interpolate(0.5, normalized=True) if g.geom_type == "LineString" else g
        k = min((ring_polys[int(i)].distance(c), int(i)) for i in ring_tree.query_nearest(c, all_matches=True))[1]
        return ring_place[named[k]]

    def clip(g):
        if sea_box.contains(g):
            return [g]
        c = g.intersection(sea_box)
        if c.is_empty:
            return []
        return [x for x in getattr(c, "geoms", [c]) if x.geom_type == g.geom_type]

    out, seen = [], set()
    outside = Counter()

    def add(sid, kind, place, g, osm, tbasis, conf, name=None, deck=None, dbasis="open", notes=None, extra=None):
        parts = clip(g)
        if not parts:
            outside[place or "unknown"] += 1
            return
        for k, p in enumerate(parts):
            rec = {"id": sid if len(parts) == 1 else f"{sid}#{k}", "kind": kind, "place": place, "name": name or None}
            if p.geom_type == "Polygon":
                rec["outline"] = [rpt(q) for q in list(p.exterior.coords)[:-1]]
            elif p.geom_type == "Point":
                rec["points"] = [rpt((p.x, p.y))]
            else:
                rec["points"] = [rpt(q) for q in p.coords]
            rec.update({"deckNavd88": deck, "deckBasis": dbasis if deck is not None else "open", "osm": osm,
                        "typeBasis": tbasis, "confidence": conf, "notes": notes})
            if extra:
                rec.update(extra)
            out.append(rec)

    lu_kind = {"pier": "pier", "breakwater": "breakwater", "marina": "marina"}
    for it in landuse["items"]:
        kind = lu_kind.get(it.get("class"))
        if not kind:
            continue
        if "outline" in it:
            g = Polygon(world_to_local(it["outline"])).buffer(0)
            if g.geom_type != "Polygon":
                continue
        elif "points" in it:
            g = LineString(world_to_local(it["points"]))
        else:
            continue
        seen.add(it["osm"])
        add(f"osm-{it['osm']}" + (it["id"][it["id"].index("#"):] if "#" in it["id"] else ""), kind, place_of(g), g,
            it["osm"], "osm-mapped", "med", name=it.get("name"))
    ikind = {"pier": "pier", "breakwater": "breakwater", "groyne": "groyne", "dock_edge": "dock", "dock": "dock",
             "berth_edge": "berth", "crane_quay": "crane-quay", "marina": "marina"}
    for group, doc in islands:
        n = Counter()
        for f in doc["features"]:
            p = f["properties"]
            kind = ikind.get(p.get("kind"))
            if not kind:
                continue
            gj = f["geometry"]
            g = Polygon(gj["coordinates"][0]).buffer(0) if gj["type"] == "Polygon" else \
                LineString(gj["coordinates"]) if gj["type"] == "LineString" else Point(gj["coordinates"][:2])
            osm = osm_way(p.get("geometry_source_url")) or (p.get("source_osm_id") if str(p.get("source_osm_id", "")).startswith(("w", "n", "r")) else None)
            if osm and osm in seen:
                continue
            if osm:
                seen.add(osm)
                sid, tbasis = f"osm-{osm}", "osm-mapped"
            else:
                n[kind] += 1
                sid, tbasis = f"{group}-{kind}-{n[kind]}", "ortho-interpreted"
            place = place_of(g)
            notes = None
            if tbasis == "ortho-interpreted":
                notes = "Traced from the 2023 orthophoto by Codex; unverified." + (
                    " Dock layout unverified: finger lengths, gangways and deck elevations open." if kind in ("dock", "marina", "pier") else "")
            add(sid, kind, place, g, osm, tbasis, "low" if tbasis == "ortho-interpreted" else p.get("confidence", "med"),
                name=p.get("name"), notes=notes)
    for f in port["features"]:
        if f["kind"] != "berth_edge":
            continue
        g = LineString(f["pts"])
        deck = f.get("crestNavd88")
        add(f["id"], "berth", place_of(g), g, None, "codex-survey", f.get("confidence", "med"), name=f.get("name"),
            deck=deck, dbasis="estimated", notes=f"{f.get('assetStatus')} (+-{f.get('uncertaintyM')} m)",
            extra={"crestUncertaintyM": f.get("crestUncertaintyM")} if deck is not None else None)
    # The marina register: its name and slips on the OSM outline that holds (or is within 100 m of) it, else a point.
    mar = [s for s in out if s["kind"] == "marina" and "outline" in s]
    mpolys = [Polygon(s["outline"]) for s in mar]
    for m in marinas["marinas"]:
        if m.get("x") is None:
            outside[m["id"]] += 1
            continue
        p = Point(m["x"], m["z"])
        if not sea_box.contains(p):
            outside[m["id"]] += 1
            continue
        best = min(((mp.distance(p), k) for k, mp in enumerate(mpolys)), default=None)
        if best is not None and best[0] <= 100.0:
            s = mar[best[1]]
            s.setdefault("register", []).append(m["id"])
            if not s["name"]:
                s["name"] = m["name"]
        else:
            add(f"marina-{m['id']}", "marina", place_of(p), p, None, "codex-survey", m.get("confidence", "med"), name=m["name"],
                notes="Position only (water/marinas.json)." + (" " + m["status"].replace("_", " ") + "." if m.get("status") else ""))
    for s in out:
        if "register" in s:
            s["register"] = sorted(s["register"])
    out.sort(key=lambda s: s["id"])
    ids = [s["id"] for s in out]
    if len(set(ids)) != len(ids):
        raise SystemExit(f"duplicate structure ids: {[i for i, c in Counter(ids).items() if c > 1][:5]}")
    return out, dict(sorted(outside.items()))


def dump(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"


def main() -> None:
    doc = build()
    text = dump(doc)
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            raise SystemExit(f"{OUT.relative_to(frame.ROOT)} is stale: run python3 tools/miami/py/waterfront.py")
        print("waterfront.json is current")
        return
    OUT.write_text(text)
    c = doc["meta"]["coverage"]
    print(f"wrote {OUT.relative_to(frame.ROOT)}: {len(text) // 1024} KB, {doc['meta']['counts']}")
    print(json.dumps(c, indent=1))


if __name__ == "__main__":
    main()
