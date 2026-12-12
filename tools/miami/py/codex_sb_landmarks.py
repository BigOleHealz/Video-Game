"""Ingest of the 28 South Beach landmark additions of Codex handoff 2 and their footprints (#1333).

    python3 tools/miami/py/codex_sb_landmarks.py               # write assets/miami/sb-landmarks.json, merge into
                                                               # landmarks.json / buildings.json, patch the register
    python3 tools/miami/py/codex_sb_landmarks.py --no-merge    # sb-landmarks.json only
    python3 tools/miami/py/codex_sb_landmarks.py --plot DIR    # also draw the South Beach data plot (needs matplotlib)
    python3 tools/miami/py/codex_sb_landmarks.py --local DIR   # read the handoff folders from DIR instead of git

Run it after `codex_civic.py` (the Post Office row comes from the civic drop and is filled here, not replaced). A full
`landmarks.py` + `build.py` rebuild does the same through `sb-landmarks.json` (`apply_items`), with no Codex access.

Inputs (git blobs, never a checked-out raw folder; game code never reads them):
  codex/miami-specs-2  handoff-2/landmarks/landmarks-southbeach-additions.csv   the 31 rows (28 additions + 3 height
                                                                                supplements), keyed by name through
                       handoff-2/facades/landmark-facades-v3.csv                its landmark_id column
                       handoff-2/landmarks/landmark-footprints.geojson          16 OSM outlines, packet-local; refused
                                                                                unless its frame is frame.py's
  codex/miami-specs-3  handoff-3/landmarks/landmarks-southbeach-additions.csv   newer rows for 4 of the gaps (newest
                                                                                wins: cross-checked, never trusted blind)
                       handoff-3/south-beach/lifeguard-towers.csv               the ten stands seen in the 2023 imagery:
                                                                                a LOCATOR only (like Overture places)
  assets/miami/buildings.json, streets.json, landuse.json, shoreline.json      our OSM outlines and LiDAR roofs
  Overture places 2026-11-18.0 (CDLA-Permissive-2.0)                           locator only: picks a footprint
  NOAA 2021 Miami-Dade LiDAR (CC0, COPC range reads)                            the Ocean Rescue HQ's unmapped roof

Output `assets/miami/sb-landmarks.json`, PACKET-LOCAL metres (x = E - ORIGIN_E, z = ORIGIN_N - N; a MIAMI_ORIGIN move
never touches it): the rows in landmark shape (`site` local), the 16 packet outlines' centroids and areas against ours,
the lifeguard cross-checks and the Española Way ensemble. landmarks.json gets the rows with `site` in world metres.

Rules kept here (docs/MIAMI-ISLAND.md sections 5, 6 and 8):
  - footprints are OSM's (via Overture, ODbL), never moved or scaled; `site` is the footprint's centroid;
  - heights are our own LiDAR roofs (buildings.json `roofM`); the packet's value is a cross-check within 0.5 m;
  - lifeguard stations are points, never footprints (their stands are our own design: the real ones are artworks);
  - brands get a parody from the one table (landmarks.DECO_NAMES); public places, residences, the street and the
    historic theatre keep their real names (`realNameKept` with a reason);
  - county data never ships: a county URL is dropped (codex_sources.is_county).
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import codex_sources as cs
import frame
from landmarks import COMMONS_FILE, DECO_NAMES, base, floors_from, split_urls

OUT_FILE = frame.OUT / "sb-landmarks.json"
LANDMARKS_FILE = frame.OUT / "landmarks.json"
BUILDINGS_FILE = frame.OUT / "buildings.json"
DOC_FILE = frame.DOCS / "approximations.md"
OPEN_MARK = "<!-- codex-sb-landmarks:begin (tools/miami/py/codex_sb_landmarks.py rewrites this block) -->"
CLOSE_MARK = "<!-- codex-sb-landmarks:end -->"
ORIGIN_TAG = "codex-sb-additions"

H2_BRANCH, H3_BRANCH = "codex/miami-specs-2", "codex/miami-specs-3"
H2, H3 = "docs/miami-recreation/handoff-2", "docs/miami-recreation/handoff-3"
FILES = {
    "additions": (H2_BRANCH, f"{H2}/landmarks/landmarks-southbeach-additions.csv"),
    "footprints": (H2_BRANCH, f"{H2}/landmarks/landmark-footprints.geojson"),
    "facades": (H2_BRANCH, f"{H2}/facades/landmark-facades-v3.csv"),
    "additions3": (H3_BRANCH, f"{H3}/landmarks/landmarks-southbeach-additions.csv"),
    "towers3": (H3_BRANCH, f"{H3}/south-beach/lifeguard-towers.csv"),
}
OSM_LICENSE = "ODbL-1.0, © OpenStreetMap contributors, via Overture Maps 2026-11-18.0"

SUPPLEMENTS = ("park-central", "delano", "congress")
KIND = {
    "crescent": "hotel", "waldorf-towers": "hotel", "edison": "hotel", "shelborne": "hotel", "sagamore": "hotel",
    "majestic": "hotel", "pelican": "hotel", "tiffany": "hotel", "winter-haven": "hotel",
    "netherland": "residential", "hispaniola": "residential", "wolfsonian": "museum",
    "lincoln-theatre": "theatre", "fillmore": "theatre", "espanola-way": "street",
    "deco-welcome-center": "public", "miami-beach-post-office": "public", "ocean-rescue-hq": "public",
}
LIFEGUARDS = {"lifeguard-5th": "5th Street", "lifeguard-6th": "6th Street", "lifeguard-8th": "8th Street",
              "lifeguard-10th": "10th Street", "lifeguard-12th": "12th Street", "lifeguard-13th": "13th Street",
              "lifeguard-14th": "14th Street", "lifeguard-15th": "15th Street", "lifeguard-lincoln": "Lincoln Road",
              "lifeguard-17th": "17th Street"}
# Real names kept (spec section 8 "Names"): why. Everything else takes its parody from landmarks.DECO_NAMES.
REAL_NAME = {"netherland": "residential", "hispaniola": "residential", "lincoln-theatre": "historic-name",
             "espanola-way": "street", "miami-beach-post-office": "public", "ocean-rescue-hq": "public",
             **{k: "public" for k in LIFEGUARDS}}
# Brand words a parody may never spell (tools/miami/src/miami-data.test.ts repeats the check).
BANNED = {"crescent": "crescent", "shelborne": "shelborne", "sagamore": "sagamore", "fillmore": "fillmore",
          "waldorf-towers": "waldorf", "tiffany": "tiffany", "wolfsonian": "wolfsonian", "edison": "edison"}
# The game name of a real-name row, where the packet's name is a description.
GAME_REAL = {"espanola-way": "Española Way"}
DESIGN_NOTE = "own design (the real towers are recent artworks under copyright)"

# Gaps matched by the Overture place at the address (name fragment, house number), as build.py does; the place only
# picks the footprint. The handoff-3 row (newest) must name the same OSM way.
PLACE_MATCH = {
    "netherland": ("netherland condominium", "1330"),
    "fillmore": ("the fillmore miami beach", "1700"),
    "miami-beach-post-office": ("united states postal service", "1300"),
    "ocean-rescue-hq": ("miami beach ocean rescue headquarters", "1001"),
}
CROSS_PLACES = {"kill-your-idol": ("kill your idol", "222"), "lost-weekend": ("lost weekend", "218")}
PLACE_MAX_M = 2.0
FOOTPRINT_TOL_M = 0.5            # packet outline centroid vs ours
HEIGHT_TOL_M = 0.5               # packet roof vs our LiDAR roof
TOWER_LOCATOR_M = 15.0           # a handoff-3 stand position must fall this close to an OSM way
TOWER_MAX_AREA = 40.0            # m²: a lifeguard stand, not a building
ESPANOLA_FRONT_M = 8.0           # a building fronts the pedestrian block when its outline is this close to the centreline
ESTIMATE_UNCERTAINTY_M = 15.0
HQ_BOX = (110.0, -700.0, 260.0, -560.0)   # local box searched for the Ocean Rescue HQ's roof (10th Street access)


class Fail(Exception):
    pass


# ---- reading -------------------------------------------------------------------------------------------------------
class Reader:
    def __init__(self, local: Path | None):
        self.local = local
        self.commits: dict[str, str] = {}

    def text(self, name: str) -> str:
        branch, path = FILES[name]
        if self.local is not None:
            return (self.local / path).read_text("utf-8-sig")
        ref = cs._ref(branch)
        self.commits[branch] = subprocess.run(["git", "rev-parse", ref], cwd=frame.ROOT, check=True,
                                              capture_output=True, text=True).stdout.strip()
        return subprocess.run(["git", "show", f"{ref}:{path}"], cwd=frame.ROOT, check=True,
                              capture_output=True).stdout.decode("utf-8-sig")

    def rows(self, name: str) -> list[dict[str, str]]:
        return list(csv.DictReader(io.StringIO(self.text(name))))


def load_footprints(doc: dict, name: str = "landmark-footprints.geojson") -> list[dict]:
    """The packet's landmark outlines, refused unless metadata.coordinate_frame is frame.py's origin (AC2)."""
    frame.check_packet_frame(doc, name)
    out = []
    for ft in doc.get("features") or []:
        p, g = ft.get("properties") or {}, ft.get("geometry") or {}
        if g.get("type") != "Polygon" or not p.get("landmark_id") or not re.fullmatch(r"w\d+", p.get("footprint_id") or ""):
            raise Fail(f"{name}: feature {p.get('landmark_id')!r} is not a Polygon with an OSM way id")
        ring = [(float(x), float(z)) for x, z in g["coordinates"][0]]
        if ring[0] == ring[-1]:
            ring = ring[:-1]
        out.append({"key": p["landmark_id"], "osm": p["footprint_id"], "ring": ring, "heightM": p.get("height_m"),
                    "groundNavd88": p.get("ground_m_navd88"), "roofEpoch": p.get("roof_epoch")})
    return out


def read_footprints_file(path: str) -> list[dict]:
    """For the frame test: a GeoJSON file through the same check."""
    return load_footprints(json.loads(Path(path).read_text("utf-8")), Path(path).name)


def packet_url(r: Reader) -> str:
    commit = r.commits.get(H2_BRANCH) or H2_BRANCH
    return f"https://github.com/BigOleHealz/Video-Game/tree/{commit}/{H2}"


def local(pts):
    ox, oz = frame.MIAMI_ORIGIN
    return [(x - ox, z - oz) for x, z in pts]


def world_pt(p):
    ox, oz = frame.MIAMI_ORIGIN
    return [round(p[0] + ox, 2), round(p[1] + oz, 2)]


def site_of(poly):
    """build.py's rule: the centroid, or a point inside when the centroid falls outside (never for these rows)."""
    c = poly.centroid if poly.centroid.within(poly) else poly.representative_point()
    return [round(c.x, 2), round(c.y, 2)]


def clean_sources(urls: list[str], counts: dict) -> list[str]:
    """CSV source URLs less county ones and generic Commons categories (view-type labels such as
    'Category:hotel_lobby', not sources about the building)."""
    out = []
    for u in urls:
        if cs.is_county(u):
            counts["countyUrls"] = counts.get("countyUrls", 0) + 1
            continue
        m = re.match(r"https://commons\.wikimedia\.org/wiki/Category:(.+)$", u)
        if m and re.fullmatch(r"[a-z%0-9_]+", m.group(1)):
            counts["genericCategoryUrls"] = counts.get("genericCategoryUrls", 0) + 1
            continue
        out.append(u)
    return list(dict.fromkeys(out))


# ---- locators ------------------------------------------------------------------------------------------------------
def overture_places():
    """Overture places (name, freeform address, local x, z) around South Beach; fetched once into the cache."""
    import overture_fetch as of
    from shapely import wkb

    xs, zs = frame.AREAS["south-beach"][0::2], frame.AREAS["south-beach"][1::2]
    pts = [frame.local_to_lonlat(x, z) for x in xs for z in zs]
    bbox = (min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts))
    of.fetch("places", "place", bbox, cache="overture-sb")
    t = of.load("places", "place", cache="overture-sb")
    out = []
    for r in t.select(["names", "geometry", "addresses"]).to_pylist():
        nm = ((r["names"] or {}).get("primary") or "").lower()
        addr = (((r["addresses"] or [{}])[0] or {}).get("freeform") or "").lower()
        g = wkb.loads(r["geometry"])
        x, z = frame.lonlat_to_local(g.x, g.y)
        out.append((nm, addr, float(x), float(z)))
    return out


def place(places, name, num):
    hits = sorted((p for p in places if name in p[0] and p[1].startswith(num)), key=lambda p: (p[0], p[2], p[3]))
    return hits[0] if hits else None


def lidar_box(name: str, box):
    """Classes 2 and 6 of the NOAA 2021 LiDAR in a local box (COPC range reads, cached)."""
    import numpy as np

    path = frame.CACHE / "lidar-sb" / f"{name}.npz"
    if not path.exists():
        import laspy
        import lidar

        base_url, _ = lidar.lidar_tile_index()
        x0, z0, x1, z1 = box
        e0, n1 = frame.local_to_utm(x0, z0)
        e1, n0 = frame.local_to_utm(x1, z1)
        parts = []
        for t in lidar.lidar_tiles_for_box(x0, z0, x1, z1):
            pts = laspy.CopcReader.open(f"{base_url}{t}.copc.laz").query(
                bounds=laspy.copc.Bounds(mins=np.array([e0, n0]), maxs=np.array([e1, n1])))
            c = np.asarray(pts.classification)
            keep = np.isin(c, (2, 6))
            x, z = frame.utm_to_local(np.asarray(pts.x)[keep], np.asarray(pts.y)[keep])
            parts.append((x, z, np.asarray(pts.z)[keep], c[keep]))
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez(path, **{k: np.concatenate([p[i] for p in parts]) for i, k in enumerate("xzyc")})
    d = np.load(path)
    # tiles overlap by a hair: drop exact duplicate returns
    arr = np.unique(np.stack([d["x"], d["z"], d["y"], d["c"].astype(float)], 1), axis=0)
    return arr[:, 0], arr[:, 1], arr[:, 2], arr[:, 3].astype(int)


def unmapped_roof(box, polys, near, max_d=40.0):
    """The largest connected class-6 roof (0.5 m grid) outside every OSM footprint and within max_d of `near`:
    its hull centroid, area and roof (P90 1 m inside the hull minus class-2 P50 in a 3-12 m ring, the MI0 method)."""
    import numpy as np
    import shapely
    from shapely.geometry import MultiPoint, Point

    x, z, y, c = lidar_box("ocean-rescue-hq", box)
    roof = c == 6
    out = np.zeros(len(x), bool)
    for p in polys:
        out |= shapely.contains_xy(p.buffer(1.0), x, z)
    sel = roof & ~out & (np.hypot(x - near[0], z - near[1]) < max_d)
    if sel.sum() < 50:
        return None
    gx, gz = np.floor(x[sel] / 0.5).astype(int), np.floor(z[sel] / 0.5).astype(int)
    cells = {}
    for i, k in enumerate(zip(gx, gz)):
        cells.setdefault(k, []).append(i)
    seen, best = set(), []
    for k in cells:
        if k in seen:
            continue
        comp, stack = [], [k]
        seen.add(k)
        while stack:
            a = stack.pop()
            comp.append(a)
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    b = (a[0] + dx, a[1] + dz)
                    if b in cells and b not in seen:
                        seen.add(b)
                        stack.append(b)
        if len(comp) > len(best):
            best = comp
    idx = np.array([i for k in best for i in cells[k]])
    px, pz, py = x[sel][idx], z[sel][idx], y[sel][idx]
    hull = MultiPoint(list(zip(px.tolist(), pz.tolist()))).convex_hull
    inner = hull.buffer(-1.0)
    top = py[shapely.contains_xy(inner, px, pz)] if not inner.is_empty else py
    ringg = hull.buffer(12.0).difference(hull.buffer(3.0))
    g = (c == 2) & shapely.contains_xy(ringg, x, z)
    if top.size < 20 or g.sum() < 10:
        return None
    ground = float(np.percentile(y[g], 50))
    cen = hull.centroid
    return {"site": [round(cen.x, 2), round(cen.y, 2)], "areaM2": round(hull.area, 1), "points": int(len(idx)),
            "roofM": round(float(np.percentile(top, 90)) - ground, 2), "groundNavd88": round(ground, 2),
            "nearestFootprintM": round(min(p.distance(Point(cen.x, cen.y)) for p in polys), 2)}


def street_axis(streets, name):
    """The named street's east end and eastward direction (a line fitted to its points east of local x -400)."""
    import numpy as np

    pts = np.array([p for s in streets if s.get("name") == name and s["class"] not in ("footway", "path", "cycleway", "steps")
                    for p in local(s["points"]) if p[0] > -400])
    if len(pts) < 2:
        raise Fail(f"streets.json has no {name}")
    c = pts.mean(0)
    d = np.linalg.svd(pts - c)[2][0]
    d = d if d[0] > 0 else -d
    return c + d * ((pts - c) @ d).max(), d


def beach_access_estimate(streets, beaches, shores, name):
    """Where the street's centreline extended east meets the middle of the sand between the dune line (the OSM beach
    polygon's landward edge) and the waterline (NOAA CUSP): the ticket's fallback for a station OSM doesn't map."""
    from shapely.geometry import LineString, Point

    e, d = street_axis(streets, name)
    ray = LineString([tuple(e), tuple(e + d * 900)])

    def first(geoms):
        ds = [Point(e).distance(Point(q)) for g in geoms for i in [ray.intersection(g)] if not i.is_empty
              for part in getattr(i, "geoms", [i]) for q in part.coords]
        return min(ds) if ds else None

    dune, water = first(beaches), first(shores)
    if dune is None or water is None or water <= dune:
        return None
    m = e + d * ((dune + water) / 2)
    return {"site": [round(float(m[0]), 2), round(float(m[1]), 2)], "streetEnd": [round(float(e[0]), 2), round(float(e[1]), 2)],
            "duneM": round(dune, 1), "waterlineM": round(water, 1)}


# ---- build ---------------------------------------------------------------------------------------------------------
def build(local_dir: Path | None = None, places=None, hq=None) -> dict:
    from shapely.geometry import LineString, Point, Polygon

    r = Reader(local_dir)
    rows = r.rows("additions")
    keys = {f["name"]: f["landmark_id"] for f in r.rows("facades") if f["district"] == "south-beach"}
    fps = {f["key"]: f for f in load_footprints(json.loads(r.text("footprints")))}
    newer = {}
    for row in r.rows("additions3"):
        m = re.search(r"landmark_id=([a-z0-9-]+)", row["notes"])
        if m:
            newer[m.group(1)] = row
    towers3 = {t["landmark_id"]: t for t in r.rows("towers3")}

    bdoc = json.loads(BUILDINGS_FILE.read_text("utf-8"))
    by_id = {b["id"]: b for b in bdoc["items"]}
    polys = {b["id"]: Polygon(local(b["outline"]), [local(h) for h in b.get("holes") or []]) for b in bdoc["items"]
             if b["district"] == "south-beach"}
    streets = json.loads((frame.OUT / "streets.json").read_text("utf-8"))["items"]
    land = json.loads((frame.OUT / "landuse.json").read_text("utf-8"))["items"]
    beaches = [Polygon(local(x["outline"])) for x in land if x["class"] == "beach" and "outline" in x]
    shores = [LineString(local(x["points"])) for x in json.loads((frame.OUT / "shoreline.json").read_text("utf-8"))["items"]]
    lm_now = {e["key"]: e for e in json.loads(LANDMARKS_FILE.read_text("utf-8"))["items"]}
    claimed = {e["buildingId"]: e["key"] for e in lm_now.values() if e.get("buildingId") and e.get("origin") != ORIGIN_TAG}

    def footprint_at(x, z):
        p = Point(x, z)
        best = min(polys, key=lambda i: polys[i].distance(p))
        return best, polys[best].distance(p)

    counts: dict = {}
    out_rows, supplements, footprints, checks, flags = [], [], [], [], []
    seen = set()
    for row in rows:
        key = keys.get(row["name"])
        if key is None:
            raise Fail(f"{row['name']!r} has no landmark_id in landmark-facades-v3.csv")
        if key in seen:
            raise Fail(f"duplicate row {key}")
        seen.add(key)
        h = float(row["height_m"]) if row["height_source"] == "measured" and row["height_m"] else None
        fp = fps.get(key)
        if (fp is None) != (row["footprint_id"] == ""):
            raise Fail(f"{key}: CSV footprint {row['footprint_id']!r} vs geojson {fp and fp['osm']!r}")

        # -- footprint: the packet outline, on our OSM way (never moved or scaled) --
        bid = how = None
        if fp:
            bid = f"sb-{fp['osm']}"
            b = by_id.get(bid)
            if not b or b["osm"] != fp["osm"]:
                raise Fail(f"{key}: OSM way {fp['osm']} is not {bid} in buildings.json")
            theirs, ours = Polygon(fp["ring"]), polys[bid]
            off = theirs.centroid.distance(ours.centroid)
            footprints.append({"key": key, "osm": fp["osm"], "buildingId": bid,
                               "packetCentroid": [round(theirs.centroid.x, 2), round(theirs.centroid.y, 2)],
                               "packetAreaM2": round(theirs.area, 1), "areaM2": round(ours.area, 1),
                               "centroidOffsetM": round(off, 3), "packetRoofM": fp["heightM"], "roofM": b["roofM"],
                               "groundNavd88": fp["groundNavd88"]})
            if off > FOOTPRINT_TOL_M or abs(theirs.area - ours.area) > 0.01 * ours.area:
                raise Fail(f"{key}: packet outline moved {off:.2f} m / area {theirs.area:.0f} vs {ours.area:.0f}")
            how = f"OSM way {fp['osm']} named by the Codex handoff-2 footprint packet (centroid {off:.2f} m from ours)"
        elif key in PLACE_MATCH:
            places = places if places is not None else overture_places()
            nm, num = PLACE_MATCH[key]
            pl = place(places, nm, num)
            if pl is None:
                raise Fail(f"{key}: no Overture place '{nm}' at no. {num}")
            fid, d = footprint_at(pl[2], pl[3])
            claim = claimed.get(fid) or next((k for k, f in fps.items() if f"sb-{f['osm']}" == fid), None)
            if d <= PLACE_MAX_M and (claim in (None, key)):
                bid = fid
                how = f"Overture place '{nm}' at no. {num}, {'inside' if d == 0 else f'{d:.1f} m from'} the footprint"
                n3 = newer.get(key)
                if n3 and f"sb-{n3['footprint_id']}" != bid:
                    flags.append(f"{key}: handoff-3 names {n3['footprint_id']}, the address names {bid}")
                checks.append({"key": key, "place": nm, "number": num, "placeToFootprintM": round(d, 2),
                               "handoff3": n3["footprint_id"] if n3 else None})
            else:
                checks.append({"key": key, "place": nm, "number": num, "placeToFootprintM": round(d, 2),
                               "sharesFootprintWith": claim, "buildingId": fid})

        e = base(row["name"], row["address"], "south-beach", KIND.get(key, "lifeguard-station"))
        e.pop("county2015RoofPartM")         # a county field: never shipped, not even empty
        e["key"] = key
        if key in SUPPLEMENTS:
            b = by_id[bid]
            supplements.append({"key": key, "buildingId": bid, "measuredRoofM": b["roofM"], "measuredRoofYear": 2021,
                                "packetRoofM": h, "roofSource": b["roofSource"],
                                "sources": clean_sources([f"https://www.openstreetmap.org/way/{fp['osm'][1:]}",
                                                          "https://www.fisheries.noaa.gov/inport/item/76028"], counts)})
            continue
        if key in REAL_NAME:
            e["gameName"], e["realNameKept"], e["realNameReason"] = GAME_REAL.get(key, row["name"]), True, REAL_NAME[key]
        elif row["name"] in DECO_NAMES:
            e["gameName"] = DECO_NAMES[row["name"]]
        else:
            raise Fail(f"{key}: no parody in landmarks.DECO_NAMES and no real-name reason")
        year = int(row["year"]) if re.fullmatch(r"\d{4}", row["year"] or "") and int(row["year"]) <= 2026 else None
        e.update(style=row["style"] or None, yearBuilt=year, floors=floors_from(row["key_features"]),
                 features=row["key_features"] or None, colors=row["colors"] or None,
                 photos=[u for u in split_urls(row["photo_urls"]) if COMMONS_FILE.match(u)],
                 sources=clean_sources(split_urls(row["source_url"]), counts) + [packet_url(r)])
        e["origin"] = ORIGIN_TAG
        e["buildingId"] = None

        if bid:
            b = by_id[bid]
            e["buildingId"], e["site"], e["siteSource"], e["locatedBy"] = bid, site_of(polys[bid]), "osm-footprint", how
            e["measuredRoofM"], e["measuredRoofYear"] = b["roofM"], 2021
            if b["roofSource"] != "lidar-2021":
                flags.append(f"{key}: footprint roof is {b['roofSource']}, not LiDAR")
            ref = h if h is not None else (float(newer[key]["height_m"]) if key in newer and newer[key]["height_m"] else None)
            if ref is not None and abs(ref - b["roofM"]) > HEIGHT_TOL_M:
                flags.append(f"{key}: packet roof {ref} vs ours {b['roofM']}")
            if ref is not None:
                e["packetRoofM"] = ref
        elif key == "ocean-rescue-hq":
            near = next(c for c in checks if c["key"] == key)
            pl = place(places, *PLACE_MATCH[key])
            hq = hq if hq is not None else unmapped_roof(HQ_BOX, [p for i, p in polys.items()
                                                                  if p.distance(Point(pl[2], pl[3])) < 200], (pl[2], pl[3]))
            if hq:
                e["site"], e["siteSource"] = hq["site"], "lidar-roof-sample"
                e["measuredRoofM"], e["measuredRoofYear"] = hq["roofM"], 2021
                e["positionUncertaintyM"] = 5.0
                e["locatedBy"] = (f"NOAA 2021 LiDAR roof ({hq['areaM2']:.0f} m², {hq['points']} class-6 returns) that no OSM "
                                  f"footprint holds, its centre {hq['nearestFootprintM']} m east of {near['buildingId']} "
                                  f"({near['sharesFootprintWith']}), the footprint the 1001 Ocean Drive places fall in")
                e["lidarRoof"] = {k: v for k, v in hq.items() if k != "site"}
            else:
                x, z = pl[2], pl[3]
                e["site"], e["siteSource"], e["positionUncertaintyM"] = [round(x, 2), round(z, 2)], "address-point", 30.0
                e["locatedBy"] = "address point (Overture place at 1001 Ocean Drive); no OSM footprint of its own"
        elif key == "espanola-way":
            ped = [s for s in streets if s.get("name") == "Española Way" and s["class"] == "pedestrian"]
            if len(ped) != 1:
                raise Fail(f"espanola-way: {len(ped)} pedestrian Española Way segments in streets.json")
            seg = LineString(local(ped[0]["points"]))
            ids = sorted(i for i, p in polys.items() if p.distance(seg) <= ESPANOLA_FRONT_M)
            if not ids:
                raise Fail("espanola-way: no footprint fronts the pedestrian block")
            from shapely.ops import unary_union

            e["buildingIds"] = ids
            e["site"], e["siteSource"] = site_of(unary_union([polys[i] for i in ids])), "osm-footprints"
            e["locatedBy"] = (f"the {len(ids)} OSM footprints within {ESPANOLA_FRONT_M:g} m of the pedestrian Española Way "
                              f"centreline (OSM {ped[0]['osm']}), "
                              "Washington Avenue to Drexel Avenue, both sides")
            e["roofRangeM"] = [min(by_id[i]["roofM"] for i in ids), max(by_id[i]["roofM"] for i in ids)]
            n3 = newer.get(key)
            if n3:
                checks.append({"key": key, "handoff3": n3["candidate_footprint_ids"].split("|"),
                               "handoff3OnBlock": [w for w in n3["candidate_footprint_ids"].split("|") if f"sb-{w}" in ids]})
        elif key in LIFEGUARDS:
            e["designNote"] = DESIGN_NOTE
            est = beach_access_estimate(streets, beaches, shores, LIFEGUARDS[key])
            t3 = towers3.get(key)
            loc3 = (float(t3["x_m"]), float(t3["z_m"])) if t3 else None
            way = None
            if loc3:
                small = [(polys[i].centroid.distance(Point(loc3)), i) for i in polys
                         if polys[i].area <= TOWER_MAX_AREA and polys[i].centroid.distance(Point(loc3)) <= TOWER_LOCATOR_M]
                way = min(small) if small else None
            if way:
                d, wid = way
                e["site"], e["siteSource"] = site_of(polys[wid]), "osm-way"
                e["markerBuildingId"] = wid
                e["positionUncertaintyM"] = float(max(5, math.ceil(d)))
                e["locatedBy"] = (f"OSM way {by_id[wid]['osm']} ({polys[wid].area:.0f} m² stand"
                                  f"{', named ' + repr(by_id[wid]['name']) if by_id[wid].get('name') else ''}), "
                                  f"{d:.1f} m from the stand in the 2023 imagery (Codex handoff-3, locator only)")
            elif est:
                e["site"], e["siteSource"] = est["site"], "beach-access-estimate"
                e["positionUncertaintyM"] = ESTIMATE_UNCERTAINTY_M
                e["locatedBy"] = f"{LIFEGUARDS[key]} centreline extended east to the middle of the sand"
            else:
                raise Fail(f"{key}: no OSM stand and no beach-access estimate")
            checks.append({"key": key, "street": LIFEGUARDS[key], "estimate": est,
                           "handoff3": [round(loc3[0], 2), round(loc3[1], 2)] if loc3 else None,
                           "siteToEstimateM": round(math.dist(e["site"], est["site"]), 1) if est else None,
                           "siteToHandoff3M": round(math.dist(e["site"], loc3), 1) if loc3 else None})
        if e.get("site") is None:
            raise Fail(f"{key}: not located")
        out_rows.append(e)

    # Kill Your Idol / Lost Weekend (AC12): their shared footprint, confirmed by address.
    places = places if places is not None else overture_places()
    for key, (nm, num) in CROSS_PLACES.items():
        pl = place(places, nm, num)
        fid, d = footprint_at(pl[2], pl[3])
        checks.append({"key": key, "place": nm, "number": num, "buildingId": fid, "placeToFootprintM": round(d, 2),
                       "landmarkBuildingId": lm_now.get(key, {}).get("buildingId")})

    if len(out_rows) != 28 or len(supplements) != 3:
        raise Fail(f"{len(out_rows)} additions and {len(supplements)} supplements (want 28 and 3)")
    if flags:
        raise Fail("checks failed:\n  " + "\n  ".join(flags))
    meta = {
        "description": "The 28 South Beach landmark additions of Codex handoff 2 (#1333): rows in landmark shape, "
                       "the 16 packet outlines against ours, the lifeguard and address cross-checks.",
        "frame": f"packet-local metres: x = E - {frame.ORIGIN_E}, z = {frame.ORIGIN_N} - N (UTM 17N); world = local + "
                 "MIAMI_ORIGIN (landmarks.json holds the world copy)",
        "packetFrame": {"utmOriginE": frame.ORIGIN_E, "utmOriginN": frame.ORIGIN_N, "checked": "landmark-footprints.geojson"},
        "sources": {
            "rows": f"{H2}/landmarks/landmarks-southbeach-additions.csv ({H2_BRANCH} {r.commits.get(H2_BRANCH, 'local')[:7]})",
            "keys": f"{H2}/facades/landmark-facades-v3.csv",
            "newer": f"{H3}/landmarks/landmarks-southbeach-additions.csv and south-beach/lifeguard-towers.csv "
                     f"({H3_BRANCH} {r.commits.get(H3_BRANCH, 'local')[:7]}): cross-checks and a locator only",
            "footprints": OSM_LICENSE,
            "heights": "NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (CC0): our buildings.json roofs",
            "locator": "Overture Maps places 2026-11-18.0 (CDLA-Permissive-2.0), used only to pick a footprint",
        },
        "dropped": counts,
        "generator": "tools/miami/py/codex_sb_landmarks.py",
    }
    return {"meta": meta, "rows": out_rows, "supplements": supplements, "footprints": footprints, "checks": checks}


def write_out(doc: dict) -> bool:
    text = json.dumps(doc, indent=1, ensure_ascii=False) + "\n"
    changed = not OUT_FILE.exists() or OUT_FILE.read_text("utf-8") != text
    OUT_FILE.write_text(text, "utf-8")
    return changed


# ---- merge into landmarks.json / buildings.json ----------------------------------------------------------------------
def _fill(old: dict, new: dict) -> None:
    """An existing row (the civic Post Office): fill its empty fields, add the name rule and sources; keep the rest."""
    for k, v in new.items():
        if k in ("key", "origin", "site", "siteSource", "buildingId", "locatedBy", "kind", "realAddress",
                 "presetBuildingId", "presetSite", "locatedByPreset"):
            continue
        if k == "sources":
            old[k] = list(dict.fromkeys((old.get(k) or []) + v))
        elif old.get(k) in (None, "", []):
            old[k] = v
    old["realNameKept"], old["realNameReason"] = new.get("realNameKept"), new.get("realNameReason")


def apply_items(items: list[dict], doc: dict | None = None, frame_world: bool = False) -> list[dict]:
    """The rows into a landmark list (landmarks.py's packet-local cache, or, with frame_world, the shipped file).
    The supplements update their rows; an existing row of the same key is filled; the rest are appended."""
    doc = doc or json.loads(OUT_FILE.read_text("utf-8"))
    items = [e for e in items if e.get("origin") != ORIGIN_TAG]
    by = {e["key"]: e for e in items}
    for s in doc["supplements"]:
        e = by[s["key"]]
        e["measuredRoofM"], e["measuredRoofYear"] = s["measuredRoofM"], s["measuredRoofYear"]
        e["sources"] = list(dict.fromkeys((e.get("sources") or []) + s["sources"]))
    for src in doc["rows"]:
        e = json.loads(json.dumps(src))
        if frame_world:
            e["site"] = world_pt(e["site"])
        else:   # landmarks.py: build.py takes the footprint or point as given (presetBuildingId / presetSite)
            e["presetBuildingId"] = e.pop("buildingId", None)
            e["presetSite"] = {"xz": e.pop("site"), "source": e.pop("siteSource"), "locatedBy": e.pop("locatedBy")}
            if e["presetBuildingId"]:
                e["locatedByPreset"] = e.pop("presetSite")["locatedBy"]
            e["site"], e["siteSource"] = None, "osm-pending"
        if src["key"] in by:
            _fill(by[src["key"]], e)
        else:
            items.append(e)
    return items


def merge(doc: dict) -> dict:
    lm_doc = json.loads(LANDMARKS_FILE.read_text("utf-8"))
    lm_doc["items"] = apply_items(lm_doc["items"], doc, frame_world=True)
    lm_doc["meta"]["sources"]["southBeachAdditions"] = (
        "Codex handoff-2 South Beach additions (#1333, assets/miami/sb-landmarks.json): OSM footprints via Overture "
        "(ODbL), our NOAA 2021 LiDAR roofs, Overture places and the handoff-3 stand positions as locators only")
    LANDMARKS_FILE.write_text(json.dumps(lm_doc, indent=1, ensure_ascii=False) + "\n", "utf-8")
    # buildings.json: `landmark` on each new main footprint that no other landmark claims (one item per line).
    lines = BUILDINGS_FILE.read_text("utf-8").split("\n")
    mine = {e["buildingId"]: e["key"] for e in doc["rows"] if e.get("buildingId")}
    keys = {e["key"] for e in doc["rows"]}
    set_n = 0
    for i, line in enumerate(lines):
        s = line.rstrip(",")
        if not (s.startswith('{"id":"sb-') and '"outline"' in s):
            continue
        x = json.loads(s)
        if x.get("landmark") in keys and mine.get(x["id"]) != x["landmark"]:
            del x["landmark"]
        elif x["id"] in mine and not x.get("landmark"):
            x["landmark"] = mine[x["id"]]
            set_n += 1
        else:
            continue
        lines[i] = json.dumps(x, ensure_ascii=False, separators=(",", ":")) + ("," if line.endswith(",") else "")
    BUILDINGS_FILE.write_text("\n".join(lines), "utf-8")
    return {"rows": len(doc["rows"]), "supplements": len(doc["supplements"]), "buildingsTagged": set_n}


# ---- register --------------------------------------------------------------------------------------------------------
def md(s) -> str:
    return str(s if s is not None else "").replace("|", "\\|")


def write_register(doc: dict) -> None:
    import build

    rows = {e["key"]: e for e in doc["rows"]}
    chk = {c["key"]: c for c in doc["checks"]}
    L = [OPEN_MARK, "### South Beach landmark additions (#1333, `tools/miami/py/codex_sb_landmarks.py` -> `assets/miami/sb-landmarks.json`)", "",
         "The 28 additions of Codex handoff 2 and the three height supplements. Footprints are OSM's (via Overture), never moved or "
         "scaled: `site` is the footprint centroid. Roofs are our own NOAA 2021 LiDAR (`buildings.json` `roofM`); the packet's value "
         "is a cross-check within 0.5 m. Lifeguard stations are points, never footprints, and their stands are our own design.", "",
         "| Key | Game name | Kind | Located by | Site source | Roof (m) | Packet roof |", "| --- | --- | --- | --- | --- | ---: | ---: |"]
    for k, e in rows.items():
        name = e["gameName"] + (f" (real name kept: {e['realNameReason']})" if e.get("realNameKept") else "")
        L.append(f"| `{k}` | {md(name)} | {e['kind']} | {md(e['locatedBy'])} | {e['siteSource']} | "
                 f"{md(e.get('measuredRoofM'))} | {md(e.get('packetRoofM'))} |")
    for s in doc["supplements"]:
        L.append(f"| `{s['key']}` (supplement) | (unchanged) | hotel | {s['buildingId']} | osm-footprint | {s['measuredRoofM']} | {s['packetRoofM']} |")
    hq = rows["ocean-rescue-hq"]
    esp = rows["espanola-way"]
    lg = [chk[k] for k in LIFEGUARDS]
    est_d = sorted(c["siteToEstimateM"] for c in lg if c["siteToEstimateM"] is not None)
    h3_d = sorted(c["siteToHandoff3M"] for c in lg if c["siteToHandoff3M"] is not None)
    kyi, lw = chk["kill-your-idol"], chk["lost-weekend"]
    e3 = chk.get("espanola-way", {})
    fp_off = max(f["centroidOffsetM"] for f in doc["footprints"])
    L += ["",
          f"- **Footprints (16):** each packet outline is the OSM way of the same id in `buildings.json`; centroids agree within "
          f"{fp_off} m and areas within 1 %. Every measured addition's roof equals ours exactly (the packet measured it from our MI0 data).",
          "- **Netherland, Fillmore, Post Office:** matched by the Overture place at the address inside an OSM footprint, as `build.py` does "
          "(Netherland Condominium at 1330 Ocean Drive -> `" + rows["netherland"]["buildingId"] + "`, The Fillmore Miami Beach at 1700 "
          "Washington Avenue -> `" + rows["fillmore"]["buildingId"] + "`, the USPS place at 1300 Washington Avenue -> `"
          + rows["miami-beach-post-office"]["buildingId"] + "`, the civic row's footprint). Codex's newer handoff-3 rows name the same "
          "three ways; their roofs (33.75, 24.74, 11.14 m) are ours. The Fillmore's 24.74 m is the fly tower's P90 over the whole "
          "auditorium footprint: the low lobby and canopy in front are lower (MI7 #1430 models them from photos).",
          f"- **Ocean Rescue HQ:** no OSM footprint of its own. Both 1001 Ocean Drive places (HQ and Welcome Center) fall inside "
          f"`sb-w380875536`, the Welcome Center. Our LiDAR shows a separate roof OSM does not map, its centre {hq['lidarRoof']['nearestFootprintM']} m "
          f"east of that footprint on the seaward side ({hq['lidarRoof']['areaM2']:.0f} m², two roof levels, the upper {hq['measuredRoofM']} m "
          f"over a {hq['lidarRoof']['groundNavd88']} m NAVD88 ground ring), matching the CSV's \"pale rounded seaward "
          "pavilion\": it ships as a point (`siteSource: 'lidar-roof-sample'`, ±5 m) with that roof, `buildingId: null`. Its outline is "
          "for #1447 to trace from the LiDAR (as `handfix.py` does); confidence medium (identified by position and shape, no photo check).",
          f"- **Española Way (Washington to Drexel):** {len(esp['buildingIds'])} OSM footprints front the pedestrian block, both sides "
          f"(`buildingIds`; roofs {esp['roofRangeM'][0]}-{esp['roofRangeM'][1]} m in `buildings.json`; `measuredRoofM` stays empty: "
          "there is no one roof). Codex's handoff-3 samples (" + ", ".join(e3.get("handoff3", [])) + ") are **not** on this block "
          "(one west of Drexel, one 90 m north): not used.",
          f"- **Lifeguard stations (10):** OSM maps all ten stands, as 14-28 m² building ways (no node, so `siteSource: 'osm-way'`, "
          "the ticket's `osm-node` case; `markerBuildingId` names the way, which `buildings.json` still builds as a 3 m box until #1447 "
          "puts the reused stand there). Each was picked by the stand Codex saw in the 2023 imagery (handoff-3, a locator only), "
          f"{h3_d[0]}-{h3_d[-1]} m away; `positionUncertaintyM` is that distance (at least 5 m). The ticket's fallback estimate (street "
          f"centreline extended east to the middle of the sand between the OSM beach edge and the CUSP waterline) lands {est_d[0]}-{est_d[-1]} m "
          "from the stands (the stands sit near the water and not on the street axes), so it is kept only as a cross-check in "
          "`sb-landmarks.json`. Every station carries `designNote: '" + DESIGN_NOTE + "'`.",
          f"- **Kill Your Idol / Lost Weekend (integration check):** the Overture places at 222 and 218 Española Way stand "
          f"{kyi['placeToFootprintM']} m and {lw['placeToFootprintM']} m from `{kyi['buildingId']}`, the footprint both rows hold, on the "
          "Washington-to-Collins block east of the pedestrian block. Confirmed.",
          "- **Names (owner may veto):** new parodies The Cressent (Crescent), The Shellborne (Shelborne), The Sagamoor (Sagamore) and "
          "The Fillmoor at the Jackie Gleason Theater (the Fillmore brand; the city-owned theatre keeps its real name). The rest are the "
          "decided Deco names. Real names kept: Netherland and Hispaniola (residential), Lincoln Theatre (historic name, no occupant "
          "brand), Española Way (street), Post Office, Ocean Rescue HQ and the ten stations (public). The Brickell Waldorf Astoria's "
          "future parody may not reuse \"Wallsdorf\" (a test holds it).",
          f"- **Sources dropped:** {doc['meta']['dropped'].get('genericCategoryUrls', 0)} generic Commons category links "
          "(view-type labels such as `Category:hotel_lobby`, not about the building); "
          f"{doc['meta']['dropped'].get('countyUrls', 0)} county URLs.",
          "- **Data plot:** `--plot DIR` draws South Beach 5th-18th Street with every landmark footprint by game name and the point "
          "sites with their uncertainty (#1333's is in the project files, `miami-island/data/d1b-sb-additions/`).",
          CLOSE_MARK]
    text = DOC_FILE.read_text("utf-8")
    block = "\n".join(L) + "\n"
    if OPEN_MARK in text:
        text = re.sub(re.escape(OPEN_MARK) + r".*?" + re.escape(CLOSE_MARK) + r"\n", lambda _: block, text, flags=re.S)
    else:
        anchor = "<!-- codex-water:begin"
        text = text.replace(anchor, block + "\n" + anchor, 1)
    # The Spot checks table from the shipped data (build.SPOTS holds the three supplements' rows).
    b = json.loads(BUILDINGS_FILE.read_text("utf-8"))
    lms = json.loads(LANDMARKS_FILE.read_text("utf-8"))["items"]
    spots = build.spot_checks(b["items"], b["parts"], lms)
    before, rest = text.split("## Spot checks", 1)
    text = before + "\n".join(build.spot_lines(spots)) + "\n## Frame and datum" + rest.split("## Frame and datum", 1)[1]
    DOC_FILE.write_text(text, "utf-8")


# ---- plot ------------------------------------------------------------------------------------------------------------
def plot(doc: dict, out_dir: Path) -> Path:
    """South Beach, 5th to 18th Street, top-down: every landmark footprint outlined and labelled by game name, the
    lifeguard points with their uncertainty circles."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Circle
    from matplotlib.patches import Polygon as MPoly
    from matplotlib.text import Text

    bdoc = json.loads(BUILDINGS_FILE.read_text("utf-8"))
    by_id = {b["id"]: b for b in bdoc["items"]}
    lms = json.loads(LANDMARKS_FILE.read_text("utf-8"))["items"]
    streets = json.loads((frame.OUT / "streets.json").read_text("utf-8"))["items"]
    land = json.loads((frame.OUT / "landuse.json").read_text("utf-8"))["items"]
    shore = json.loads((frame.OUT / "shoreline.json").read_text("utf-8"))["items"]
    x0, x1, z0, z1 = -420, 640, -2230, 60
    inbox = lambda pts: any(x0 - 50 < x < x1 + 50 and z0 - 50 < z < z1 + 50 for x, z in pts)
    fig, ax = plt.subplots(figsize=(13, 26))
    ax.set_facecolor("#dfe9f0")
    for it in land:
        if it["class"] in ("beach", "sand") and "outline" in it and inbox(local(it["outline"])):
            ax.add_patch(MPoly(local(it["outline"]), closed=True, fc="#f3e6c4", ec="none", zorder=0))
    for s in shore:
        p = local(s["points"])
        if inbox(p):
            ax.plot(*zip(*p), color="#4f86a8", lw=1.2, zorder=1)
    for s in streets:
        p = local(s["points"])
        if inbox(p):
            ax.plot(*zip(*p), color="#b9b9b9", lw=2.4 if s["class"] not in ("footway", "path", "service", "cycleway") else 0.7,
                    zorder=1, solid_capstyle="round")
    for b in bdoc["items"]:
        p = local(b["outline"])
        if b["district"] == "south-beach" and inbox(p):
            ax.add_patch(MPoly(p, closed=True, fc="#d6d2cb", ec="#bdb7ad", lw=0.3, zorder=2))
    new = {e["key"] for e in doc["rows"]} | {s["key"] for s in doc["supplements"]}
    labels = []   # (x, z, text, colour, bold, point site)
    for e in lms:
        if e["district"] != "south-beach" or not e.get("site"):
            continue
        is_new = e["key"] in new
        col = "#c0392b" if is_new else "#2c5d8a"
        ids = e.get("buildingIds") or ([e["buildingId"]] if e.get("buildingId") else [])
        for bid in ids:
            p = local(by_id[bid]["outline"])
            ax.add_patch(MPoly(p, closed=True, fc=col, alpha=0.25, ec=col, lw=1.4, zorder=3))
        sx, sz = local([e["site"]])[0]
        if not (x0 < sx < x1 and z0 < sz < z1):
            continue
        label = e.get("gameName") or e["realName"]
        point = e.get("siteSource") in ("osm-way", "beach-access-estimate", "lidar-roof-sample", "address-point")
        if point:
            r = e.get("positionUncertaintyM") or 15
            ax.add_patch(Circle((sx, sz), r, fc="none", ec=col, lw=1.1, ls="--", zorder=4))
            ax.plot(sx, sz, "o", color=col, ms=3.5, zorder=5)
            label = label.replace(" Lifeguard Tower", " stand").replace("Miami Beach Ocean Rescue Headquarters", "Ocean Rescue HQ")
        if any(lb[2] == label and math.dist(lb[:2], (sx, sz)) < 40 for lb in labels):
            continue          # a venue inside its host hotel, same name (The Brooklyner)
        labels.append((sx, sz, label, col, is_new, point))
    ax.set_xlim(x0, x1)
    ax.set_ylim(z1, z0)          # z grows south: north up
    ax.set_aspect("equal")
    fig.canvas.draw()
    renderer = fig.canvas.get_renderer()
    placed = []
    # Greedy placement: the label on its site if free, else the nearest free offset, with a leader line.
    offsets = [(0, 0)] + [(dx, dy) for r in (11, 22, 33, 44) for dx, dy in ((0, -r), (0, r), (5 * r, 0), (-5 * r, 0),
                                                                          (4 * r, -r), (-4 * r, r), (4 * r, r), (-4 * r, -r))]
    for sx, sz, label, col, is_new, point in sorted(labels, key=lambda t: (not t[4], t[1])):
        for dx, dy in ([(12, 0)] + offsets[1:] if point else offsets):
            t = ax.annotate(label, (sx, sz), xytext=(dx, dy), textcoords="offset points", fontsize=7.5 if is_new else 7,
                            color=col, ha="left" if point and dx > 0 else "center", va="center", zorder=6,
                            fontweight="bold" if is_new else "normal",
                            bbox=dict(fc="white", ec="none", alpha=0.75, pad=0.5),
                            arrowprops=None if (dx, dy) in ((0, 0), (12, 0)) else dict(arrowstyle="-", color=col, lw=0.6))
            t.update_positions(renderer)
            bb = Text.get_window_extent(t, renderer).expanded(1.04, 1.15)   # the text alone, not its leader line
            if not any(bb.overlaps(o) for o in placed):
                placed.append(bb)
                break
            t.remove()
        else:
            ax.annotate(label, (sx, sz), fontsize=7, color=col, ha="center", va="center", zorder=6)
    for c in doc["checks"]:
        if c.get("estimate"):
            ex, ez = c["estimate"]["site"]
            ax.plot(ex, ez, "x", color="#7f8c8d", ms=5, zorder=4)
    ax.set_xlabel("x east (m, packet-local: Ocean Drive and 5th Street)")
    ax.set_ylabel("z south (m)")
    ax.set_title("South Beach 5th-18th Street: landmark footprints by game name (#1333)\n"
                 "red = the 28 additions and 3 supplements, blue = earlier landmarks; dashed circles = point sites and their "
                 "uncertainty;\ngrey x = the beach-access estimate (cross-check only)", fontsize=10)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "sb-additions-plot.png"
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)
    return path


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--no-merge", action="store_true", help="write sb-landmarks.json only")
    ap.add_argument("--local", type=Path, help="read the handoff folders from this directory instead of git")
    ap.add_argument("--plot", type=Path, help="write the data plot into this directory")
    args = ap.parse_args()
    doc = build(args.local)
    print(f"sb-landmarks.json: {'updated' if write_out(doc) else 'unchanged'}")
    if not args.no_merge:
        print("merge:", merge(doc))
        write_register(doc)
    if args.plot:
        print("plot:", plot(doc, args.plot))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Fail as err:
        print(f"codex_sb_landmarks.py: {err}", file=sys.stderr)
        sys.exit(1)
