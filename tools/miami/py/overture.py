"""MI0 (a): Overture Maps (OSM-sourced only) + NOAA CUSP into Miami footprints, streets, rail, land use, shoreline.

Run:  cd tools/miami/py && python3 overture.py   (the Overture scan is cached and resumable; --no-fetch uses the cache only)

Reads (docs/MIAMI-ISLAND.md sections 5 and 6):
  Overture release RELEASE (overture_fetch.py): buildings/building, buildings/building_part, transportation/segment,
  transportation/connector, base/land_use, base/water, base/land, base/infrastructure, cut to frame.sea_bbox_lonlat()
  and cached under tools/miami/.cache/overture/. Only features whose geometry comes from OpenStreetMap are kept
  (ODbL); Microsoft/Google/Esri ML footprints and TomTom segments are dropped and counted.
  The packet's shoreline-cusp.geojson (NOAA CUSP, no constraints, credit NOAA NGS).

Writes:
  tools/miami/.cache/footprints.json       intermediate, local metres (not shipped directly)
  tools/miami/.cache/building-parts.json   intermediate, local metres
  assets/miami/streets.json                packet-local metres (#1644), roads and paths
  assets/miami/rail.json                   packet-local metres, rail segments
  assets/miami/landuse.json                packet-local metres, parks, sand, grass, water, land, piers, bridges...
  assets/miami/shoreline.json              packet-local metres, NOAA CUSP simplified to 0.5 m

Winding: every polygon outer ring is counter-clockwise as seen on a normal north-up map (x east to the right, z south
downward on screen), holes clockwise. In raw (x, z) numbers that is a NEGATIVE shoelace sum
sum(x_i * z_{i+1} - x_{i+1} * z_i) for outer rings (z points south). Rings carry no repeated closing point.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import split

import frame
import overture_fetch as of

RELEASE = of.RELEASE
LICENSE = f"ODbL-1.0, © OpenStreetMap contributors, via Overture Maps {RELEASE}"
OSM = "OpenStreetMap"

# Street widths when OSM has no `width` (Overture carries OSM width as width_rules but drops `lanes` and parking
# tags, so lanes x 3.3 m only applies once a lane count is known). Total paved width in metres: (two-way, one-way).
# One-way rows cover OSM's split dual carriageways (one way per direction).
CLASS_WIDTH = {
    "motorway": (21.6, 11.0), "trunk": (19.8, 9.9), "primary": (13.2, 9.9), "secondary": (9.9, 6.6),
    "tertiary": (7.4, 5.0), "residential": (7.0, 4.5), "unclassified": (6.6, 4.5), "living_street": (5.5, 4.0),
    "service": (4.5, 3.5), "unknown": (6.6, 4.5), "pedestrian": (6.0, 6.0), "track": (3.0, 3.0),
    "footway": (2.5, 2.5), "cycleway": (2.5, 2.0), "path": (2.0, 2.0), "steps": (2.0, 2.0), "bridleway": (2.5, 2.5),
}
LINK_WIDTH = (8.0, 5.0)  # *_link ramps
LANE_M = 3.3
STREET_SIMPLIFY_M = 0.2  # Douglas-Peucker on street and rail centrelines

PLACE_NAMES = {
    "Watson Island": "watson-island", "Star Island": "star-island", "Palm Island": "palm-island",
    "Hibiscus Island": "hibiscus-island", "Dodge Island": "dodge-island", "Fisher Island": "fisher-island",
    "San Marino Island": "venetian-islands", "San Marco Island": "venetian-islands", "Biscayne Island": "venetian-islands",
    "Di Lido Island": "venetian-islands", "Rivo Alto Island": "venetian-islands", "Belle Isle": "venetian-islands",
}
DISTRICT_PREFIX = {"south-beach": "sb", "south-pointe": "sp", "brickell": "bk", "downtown": "dt", "outer": "ot"}

SEA = box(*frame.SEA_LOCAL)


# ---------------------------------------------------------------- geometry helpers

def to_local(g):
    """Shapely geometry in lon/lat to local metres (orientation kept: the frame is a translation of UTM)."""
    def f(a):
        x, z = frame.lonlat_to_local(a[:, 0], a[:, 1])
        return np.column_stack([x, z])
    return shapely.transform(g, f)


def ring_out(coords, dx=0.0, dz=0.0):
    pts = [[round(x + dx, 2), round(z + dz, 2)] for x, z in coords]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts.pop()
    out = [pts[0]] if pts else []
    for p in pts[1:]:  # rounding can make neighbours equal
        if p != out[-1]:
            out.append(p)
    return out


def line_out(coords, dx=0.0, dz=0.0):
    out = []
    for x, z in coords:
        p = [round(x + dx, 2), round(z + dz, 2)]
        if not out or p != out[-1]:
            out.append(p)
    return out


def oriented(poly: Polygon) -> Polygon:
    """Outer ring CCW on a north-up map. Local (x, z) has z = -north, so it is clockwise in raw (x, z): sign=-1."""
    return orient(poly, sign=-1.0)


def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    if g.geom_type in ("MultiPolygon", "GeometryCollection"):
        return [p for q in g.geoms for p in polys(q)]
    return []


def lines(g):
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    if g.geom_type in ("MultiLineString", "GeometryCollection"):
        return [p for q in g.geoms for p in lines(q)]
    return []


def osm_id(record_id):
    """'w123@4' -> 'w123' (n/w/r)."""
    return record_id.split("@")[0] if record_id else None


def geom_sources(row):
    return [s for s in (row.get("sources") or []) if s.get("property") == ""]


def is_osm_geometry(row):
    gs = geom_sources(row)
    return bool(gs) and all(s["dataset"] == OSM for s in gs)


def primary_name(row):
    n = row.get("names") or {}
    return n.get("primary")


def covers(between, frac=0.5):
    if not between:
        return True
    return (between[1] - between[0]) >= frac


def wrap(items, source, extra=None, license_=LICENSE):
    meta = {
        "source": source,
        "license": license_,
        "release": RELEASE,
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "frame": frame.FRAME,
        "packetFrame": frame.packet_frame(
            units="metres",
            winding="polygon outer rings counter-clockwise on a north-up map (negative shoelace in raw x,z), holes clockwise, no closing point"),
    }
    if extra:
        meta.update(extra)
    return meta, items


def write_json(path, meta, items, tables=None):
    """Compact JSON: one item per line."""
    path.parent.mkdir(parents=True, exist_ok=True)
    sep = (",", ":")
    with open(path, "w") as fh:
        fh.write('{"meta":' + json.dumps(meta, separators=sep, ensure_ascii=False))
        for key, rows in (tables or {}).items():
            fh.write(f',\n"{key}":[\n')
            fh.write(",\n".join(json.dumps(r, separators=sep, ensure_ascii=False) for r in rows))
            fh.write("\n]")
        fh.write(',\n"items":[\n')
        fh.write(",\n".join(json.dumps(r, separators=sep, ensure_ascii=False) for r in items))
        fh.write("\n]}\n")
    return path.stat().st_size


# ---------------------------------------------------------------- districts and places

class Districts:
    def __init__(self, water_rows, land_rows):
        # Miami River: OSM waterway=river centreline ways named "Miami River" (Overture base/water, class river,
        # LineString), merged, then extended due west and due east to cross the whole brickell-downtown box.
        # North of it is downtown, south brickell.
        river = [to_local(shapely.from_wkb(r["geometry"])) for r in water_rows
                 if r["class"] == "river" and primary_name(r) == "Miami River"]
        river = [g for g in river if g.geom_type == "LineString"]
        merged = shapely.line_merge(MultiLineString(river)) if river else None
        if merged is None or merged.geom_type != "LineString":
            # fall back to the longest piece joined in x order
            pts = sorted({tuple(c) for g in river for c in g.coords})
            merged = LineString(pts)
        cs = list(merged.coords)
        if cs[0][0] > cs[-1][0]:
            cs.reverse()
        bx = frame.AREAS["brickell-downtown"]
        cs = [(bx[0] - 1000.0, cs[0][1])] + cs + [(bx[2] + 1000.0, cs[-1][1])]
        self.river = LineString(cs)
        self.bd_box = box(*bx)
        pieces = split(self.bd_box, self.river).geoms
        self.downtown = shapely.union_all([p for p in pieces if self._north_of_river(p.representative_point())])
        self.brickell = self.bd_box.difference(self.downtown)
        self.sb_box = box(*frame.AREAS["south-beach"])
        self.sp_box = box(*frame.AREAS["south-pointe"])
        # Places from named OSM island polygons (Overture base/land).
        self.places = []
        for r in land_rows:
            nm = primary_name(r)
            if nm in PLACE_NAMES:
                g = to_local(shapely.from_wkb(r["geometry"]))
                if g.geom_type in ("Polygon", "MultiPolygon"):
                    self.places.append((PLACE_NAMES[nm], g))
        for _, g in self.places:
            shapely.prepare(g)
        for g in (self.downtown, self.brickell, self.sb_box, self.sp_box):
            shapely.prepare(g)

    def _north_of_river(self, p):
        ray = LineString([(p.x, p.y), (p.x, frame.AREAS["brickell-downtown"][1] - 2000.0)])
        n = ray.intersection(self.river)
        k = 0 if n.is_empty else len(getattr(n, "geoms", [n]))
        return k % 2 == 0

    def place(self, p):
        for name, g in self.places:
            if g.contains(p):
                return name
        if p.x < -4800:
            return "mainland"
        if p.x > -1500:
            return "miami-beach-north" if p.y < frame.AREAS["south-beach"][1] else "miami-beach"
        if p.y > 1500 and p.x > -3500:
            return "virginia-key"
        return None

    def classify(self, p):
        """(district, place) for a local point."""
        pl = self.place(p)
        if pl in ("dodge-island", "watson-island"):
            return "outer", pl
        if self.sb_box.contains(p):
            return "south-beach", None
        if self.sp_box.contains(p):
            return "south-pointe", None
        if self.downtown.contains(p):
            return "downtown", None
        if self.brickell.contains(p):
            return "brickell", None
        return "outer", pl


# ---------------------------------------------------------------- buildings

def build_footprints(dist: Districts):
    rows = of.load("buildings", "building").to_pylist()
    kept, dropped, dropped_tall = [], Counter(), []
    non_osm_height = Counter()
    used = set()
    for r in rows:
        g = to_local(shapely.from_wkb(r["geometry"]))
        c = g.representative_point()
        if not SEA.contains(c):
            continue
        if not is_osm_geometry(r):
            for s in geom_sources(r):
                dropped[s["dataset"]] += 1
            if (r.get("height") or 0) >= 20 or (r.get("num_floors") or 0) >= 6:
                dropped_tall.append((r["id"], r.get("height"), r.get("num_floors"), round(c.x, 1), round(c.y, 1)))
            continue
        gs = geom_sources(r)
        osm = osm_id(gs[0]["record_id"])
        hsrc = [s["dataset"] for s in r["sources"] if s.get("property") == "/properties/height"]
        height_from_osm = not hsrc or all(d == OSM for d in hsrc)
        if r.get("height") is not None and not height_from_osm:
            non_osm_height[hsrc[0]] += 1
        district, place = dist.classify(c)
        base = f"{DISTRICT_PREFIX[district]}-{osm}"
        parts = polys(g)
        for i, poly in enumerate(sorted(parts, key=lambda p: -p.area)):
            poly = oriented(poly.buffer(0) if not poly.is_valid else poly)
            for poly in polys(poly):
                bid = base if i == 0 and base not in used else f"{base}-{i}"
                while bid in used:
                    bid += "x"
                used.add(bid)
                rec = {
                    "id": bid, "overtureId": r["id"], "osm": osm, "district": district,
                    "outline": ring_out(poly.exterior.coords),
                    "holes": [ring_out(h.coords) for h in poly.interiors],
                    "osmHeight": r.get("height") if height_from_osm else None,
                    "osmMinHeight": r.get("min_height"),
                    "osmLevels": r.get("num_floors"),
                    "name": primary_name(r), "class": r.get("class"), "subtype": r.get("subtype"),
                    "hasParts": bool(r.get("has_parts")), "areaM2": round(poly.area, 1),
                }
                if place and district == "outer":
                    rec["place"] = place
                kept.append(rec)
    return kept, dropped, dropped_tall, non_osm_height


def build_parts(footprints):
    rows = of.load("buildings", "building_part").to_pylist()
    by_ov = {}
    for f in footprints:
        by_ov.setdefault(f["overtureId"], f["id"])
    polys_ = [Polygon(f["outline"], f["holes"]) for f in footprints]
    tree = shapely.STRtree(polys_)
    out, skipped = [], Counter()
    for r in rows:
        g = to_local(shapely.from_wkb(r["geometry"]))
        c = g.representative_point()
        if not SEA.contains(c):
            continue
        if not is_osm_geometry(r):
            skipped["non-osm"] += 1
            continue
        bid = by_ov.get(r.get("building_id"))
        link = "overture"
        if bid is None:
            idx = tree.query(c, predicate="within")
            if len(idx):
                bid = footprints[int(min(idx, key=lambda i: polys_[i].area))]["id"]
                link = "contains"
            else:
                skipped["no-building"] += 1
        for i, poly in enumerate(sorted(polys(g), key=lambda p: -p.area)):
            poly = oriented(poly)
            osm = osm_id(geom_sources(r)[0]["record_id"])
            out.append({
                "id": f"pt-{osm}" + (f"-{i}" if i else ""), "buildingId": bid, "buildingLink": link, "osm": osm,
                "overtureId": r["id"], "outline": ring_out(poly.exterior.coords),
                "holes": [ring_out(h.coords) for h in poly.interiors],
                "height": r.get("height"), "minHeight": r.get("min_height"), "levels": r.get("num_floors"),
                "minLevel": r.get("min_floor"), "name": primary_name(r), "areaM2": round(poly.area, 1),
            })
    return out, skipped


# ---------------------------------------------------------------- segments

def seg_oneway(r):
    ow = "both"
    for a in r.get("access_restrictions") or []:
        w = a.get("when") or {}
        if a["access_type"] != "denied" or not w.get("heading"):
            continue
        if w.get("mode") or w.get("using") or w.get("vehicle") or w.get("during") or w.get("recognized"):
            continue
        if not covers(a.get("between")):
            continue
        ow = "forward" if w["heading"] == "backward" else "backward"
    return ow


def flag_info(r, field, flag):
    full, ranges = False, []
    for x in r.get(field) or []:
        if flag in (x.get("values") or []):
            if not x.get("between"):
                full = True
            else:
                ranges.append([round(x["between"][0], 4), round(x["between"][1], 4)])
    return full or bool(ranges), (None if full else ranges or None)


NETWORK_PREFIX = {"US:I": "I", "US:US": "US", "US:FL": "SR", "US:FL:Toll": "SR"}
# Street and rail fields left out of an item when they hold these values (keeps streets.json small).
SEG_DEFAULTS = {"name": None, "ref": None, "subclass": None, "lanes": None, "oneway": "both", "bridge": False,
                "tunnel": False, "link": False, "level": 0, "maxSpeedKmh": None, "widthSource": "class-default"}


def route_ref(rt):
    """Overture route -> 'I 95', 'US 1', 'SR A1A' (raw ref for other networks)."""
    pre = NETWORK_PREFIX.get(rt.get("network") or "")
    return f"{pre} {rt['ref']}" if pre else rt["ref"]


def strip_defaults(item):
    return {k: v for k, v in item.items() if not (k in SEG_DEFAULTS and SEG_DEFAULTS[k] == v and type(SEG_DEFAULTS[k]) is type(v))}


def build_segments():
    rows = of.load("transportation", "segment").to_pylist()
    dx, dz = 0.0, 0.0              # packet-local (#1644): the generators place the data through the frame
    conn_index, conn_table = {}, []

    def cidx(cid):
        if cid not in conn_index:
            conn_index[cid] = len(conn_table)
            conn_table.append(cid)
        return conn_index[cid]

    roads, rails, dropped = [], [], Counter()
    for r in rows:
        if r["subtype"] not in ("road", "rail"):
            continue
        if not is_osm_geometry(r):
            for s in geom_sources(r):
                dropped[s["dataset"]] += 1
            continue
        g = to_local(shapely.from_wkb(r["geometry"]))
        if not SEA.intersects(g):
            continue
        clipped = lines(g.intersection(SEA)) if not SEA.contains(g) else [g]
        if not clipped:
            continue
        gs = geom_sources(r)
        ways = [[osm_id(s["record_id"]), [round(b, 4) for b in s["between"]]] for s in gs if s.get("between")]
        main = max(gs, key=lambda s: (s["between"][1] - s["between"][0]) if s.get("between") else 1.0)
        oneway = seg_oneway(r)
        bridge, bridge_at = flag_info(r, "road_flags", "is_bridge")
        tunnel, tunnel_at = flag_info(r, "road_flags", "is_tunnel")
        link, _ = flag_info(r, "road_flags", "is_link")
        if r["subtype"] == "rail":
            rb, rb_at = flag_info(r, "rail_flags", "is_bridge")
            rt, rt_at = flag_info(r, "rail_flags", "is_tunnel")
            bridge, bridge_at = bridge or rb, bridge_at or rb_at
            tunnel, tunnel_at = tunnel or rt, tunnel_at or rt_at
        level, level_rules = 0, []
        for lr in r.get("level_rules") or []:
            if not lr.get("between"):
                level = lr["value"]
            else:
                level_rules.append([lr["value"], round(lr["between"][0], 4), round(lr["between"][1], 4)])
        width, wsrc = None, None
        for wr in r.get("width_rules") or []:
            if not wr.get("between") or covers(wr["between"]):
                width, wsrc = round(wr["value"], 2), "osm-width"
        cls = r.get("class")
        if width is None and r["subtype"] == "road":
            two, one = LINK_WIDTH if link else CLASS_WIDTH.get(cls, CLASS_WIDTH["unknown"])
            width, wsrc = (two if oneway == "both" else one), "class-default"
        refs = sorted({route_ref(rt) for rt in (r.get("routes") or []) if rt.get("ref")})
        speed = None
        for sl in r.get("speed_limits") or []:
            ms = sl.get("max_speed")
            if ms and not sl.get("when") and not sl.get("between"):
                speed = round(ms["value"] * (1.609344 if ms.get("unit") == "mph" else 1.0), 1)
        item = {
            "id": r["id"], "osm": osm_id(main["record_id"]), "name": primary_name(r), "ref": ";".join(refs) or None,
            "class": cls, "subclass": r.get("subclass"), "oneway": oneway, "lanes": None,
            "widthM": width, "widthSource": wsrc, "bridge": bridge, "tunnel": tunnel, "link": link, "level": level,
            "maxSpeedKmh": speed,
        }
        if len(ways) > 1:
            item["osmWays"] = ways
        if bridge_at:
            item["bridgeAt"] = bridge_at
        if tunnel_at:
            item["tunnelAt"] = tunnel_at
        if level_rules:
            item["levelRules"] = level_rules
        item["connectors"] = [[cidx(c["connector_id"]), round(c["at"], 4)] for c in (r.get("connectors") or [])]
        for k, part in enumerate(clipped):
            it = dict(item)
            if len(clipped) > 1:
                it["id"] = f"{r['id']}#{k}"
            if part is not g:
                it["clipped"] = True
            it["points"] = line_out(part.simplify(STREET_SIMPLIFY_M).coords, dx, dz)
            (rails if r["subtype"] == "rail" else roads).append(strip_defaults(it))
    return roads, rails, conn_table, dropped


# ---------------------------------------------------------------- land use / water / land / infrastructure

INFRA_KEEP_SUBTYPE = {"pier", "bridge"}
INFRA_KEEP_CLASS = {"breakwater", "platform", "ferry_terminal", "helipad", "retaining_wall", "wall", "fountain",
                    "railway_station", "subway_station"}


# Land use fields left out of an item when they hold these values.
LU_DEFAULTS = {"theme": "base", "name": None, "holes": [], "subtype": None}


def build_landuse(simplify_m: float):
    dx, dz = 0.0, 0.0              # packet-local (#1644): the generators place the data through the frame
    items, counts = [], Counter()
    for typ in ("land_use", "water", "land", "infrastructure"):
        for r in of.load("base", typ).to_pylist():
            if not is_osm_geometry(r):
                counts[f"dropped-{typ}"] += 1
                continue
            if typ == "land" and r["class"] in ("archipelago",):
                continue
            if typ == "infrastructure" and r["subtype"] not in INFRA_KEEP_SUBTYPE and r["class"] not in INFRA_KEEP_CLASS:
                continue
            g = to_local(shapely.from_wkb(r["geometry"]))
            if not SEA.intersects(g):
                continue
            clipped = not SEA.contains(g)
            if clipped:
                g = g.intersection(SEA)
            rid = osm_id(geom_sources(r)[0]["record_id"])
            base = {"id": r["id"], "osm": rid, "theme": "base", "type": typ, "class": r.get("class"),
                    "subtype": r.get("subtype"), "name": primary_name(r)}
            if clipped:
                base["clipped"] = True
            parts = []
            for p in polys(g):
                p = oriented(p.simplify(simplify_m) if simplify_m else p)
                for p in polys(p if p.is_valid else p.buffer(0)):
                    o = ring_out(p.exterior.coords, dx, dz)
                    if len(o) >= 3:
                        parts.append({"outline": o, "holes": [h for h in (ring_out(i.coords, dx, dz) for i in p.interiors) if len(h) >= 3]})
            for ln in lines(g):
                pts = line_out((ln.simplify(simplify_m) if simplify_m else ln).coords, dx, dz)
                if len(pts) >= 2:
                    parts.append({"points": pts})
            if g.geom_type in ("Point", "MultiPoint"):
                for p in getattr(g, "geoms", [g]):
                    parts.append({"point": [round(p.x + dx, 2), round(p.y + dz, 2)]})
            for k, part in enumerate(parts):
                it = dict(base)
                if len(parts) > 1:
                    it["id"] = f"{r['id']}#{k}"
                it.update(part)
                items.append({k: v for k, v in it.items() if not (k in LU_DEFAULTS and LU_DEFAULTS[k] == v)})
                counts[f"{typ}:{r.get('subtype')}/{r.get('class')}"] += 1
    return items, counts


# ---------------------------------------------------------------- shoreline

def build_shoreline():
    dx, dz = 0.0, 0.0              # packet-local (#1644): the generators place the data through the frame
    src = json.loads(frame.packet_file("shoreline-cusp.geojson").read_text())
    items = []
    for f in src["features"]:
        g = shapely.geometry.shape(f["geometry"])
        if not SEA.intersects(g):
            continue
        clipped = not SEA.contains(g)
        parts = lines(g.intersection(SEA)) if clipped else [g]
        p = f["properties"]
        for k, ln in enumerate(parts):
            pts = line_out(ln.simplify(0.5).coords, dx, dz)
            if len(pts) < 2:
                continue
            items.append({"id": p["id"] + (f"#{k}" if len(parts) > 1 else ""), "sourceId": p["id"],
                          "sourceShpRecord": p.get("source_shp_record"), "sourceRing": p.get("source_ring"),
                          "clipped": clipped, "points": pts})
    return items, src.get("metadata", {})


# ---------------------------------------------------------------- checks

def spot_checks(footprints, parts):
    """Packet roof-part centroids (cross-check only) against the OSM footprint (and part) that holds them."""
    polys_ = [Polygon(f["outline"], f["holes"]) for f in footprints]
    tree = shapely.STRtree(polys_)
    ppolys = [Polygon(p["outline"], p["holes"]) for p in parts]

    def check(label, x, z, name_hint=None):
        p = Point(x, z)
        idx = list(tree.query(p, predicate="within"))
        how = "contains" if idx else "nearest"
        if not idx:
            idx = [int(tree.nearest(p))]
        i = int(min(idx, key=lambda j: polys_[j].area))
        c = polys_[i].centroid
        f = footprints[i]
        print(f"  {label:12s} ({x:9.2f},{z:9.2f}) {how:8s} {f['id']:17s} {str(f['name'])[:28]!r:30s} centroid ({c.x:9.2f},{c.y:9.2f}) d={p.distance(c):6.2f} m  h={f['osmHeight']} lv={f['osmLevels']}")
        # OSM may split one county building into touching footprints: report the touching cluster too
        near = [int(j) for j in tree.query(polys_[i].buffer(0.5), predicate="intersects")]
        if len(near) > 1:
            u = shapely.union_all([polys_[j] for j in near]).centroid
            print(f"  {'':12s} touching cluster {[footprints[j]['id'] for j in near]} centroid ({u.x:.2f},{u.y:.2f}) d={p.distance(u):.2f} m")
        if name_hint:
            for j, g in enumerate(footprints):
                if g["name"] and name_hint.lower() in g["name"].lower() and j != i:
                    cc = polys_[j].centroid
                    print(f"  {'':12s} named {g['id']} {g['name']!r} centroid ({cc.x:.2f},{cc.y:.2f}) d={p.distance(cc):.2f} m h={g['osmHeight']} lv={g['osmLevels']}")
        for j, pp in enumerate(ppolys):
            if pp.contains(p):
                q = parts[j]
                cc = pp.centroid
                print(f"  {'':12s} part {q['id']} {q['name']!r} lv={q['levels']} h={q['height']} centroid ({cc.x:.2f},{cc.y:.2f}) d={p.distance(cc):.2f} m")

    print("\nSpot positions (local m): packet point -> OSM footprint centroid")
    check("Clevelander", 98.37, -673.52, "Clevelander")
    check("Breakwater", 84.30, -589.34, "Breakwater")
    check("Miami Tower", -5959.72, 313.20, "Miami Tower")
    # Carlyle: the packet's 16.07 m LiDAR roof part (buildings-southbeach id 676474) has its centroid here
    check("Carlyle", 156.47, -1012.84, "Carlyle")
    with open(frame.packet_file("tower-roof-controls.csv")) as fh:
        for row in csv.DictReader(fh):
            if row["name"] in ("Rise", "EAST", "Reach"):
                x, z = frame.utm_to_local(float(row["survey_easting_m"]), float(row["survey_northing_m"]))
                check(f"BCC {row['name']}", x, z)


STREET_NAMES = ["Ocean Drive", "Collins Avenue", "Washington Avenue", "Brickell Avenue", "Biscayne Boulevard",
                "MacArthur Causeway", "Rickenbacker Causeway", "Venetian", "Brickell Key Drive", "I 95", "I 395",
                "Dolphin Expressway", "Port Miami Tunnel"]


def street_coverage(roads):
    print("\nStreet coverage:")
    for n in STREET_NAMES:
        hits = [r for r in roads if (r.get("name") and n.lower() in r["name"].lower()) or (r.get("ref") and n in r["ref"].split(";"))]
        if hits:
            b = sum(1 for h in hits if h.get("bridge"))
            names = Counter(h.get("name") for h in hits).most_common(2)
            print(f"  {n:22s} {len(hits):4d} segments, {b} bridge, e.g. {names}")
        else:
            print(f"  {n:22s} MISSING")


# ---------------------------------------------------------------- main

THEMES = [("buildings", "building"), ("buildings", "building_part"), ("transportation", "segment"),
          ("transportation", "connector"), ("base", "land_use"), ("base", "water"), ("base", "land"),
          ("base", "infrastructure")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true", help="use the cache only")
    ap.add_argument("--simplify", type=float, default=0.3, help="Douglas-Peucker tolerance (m) for land use polygons")
    args = ap.parse_args()
    bbox = frame.sea_bbox_lonlat()
    if not args.no_fetch:
        for th, ty in THEMES:
            of.fetch(th, ty, bbox)

    dist = Districts(of.load("base", "water").to_pylist(), of.load("base", "land").to_pylist())

    fps, dropped, tall, non_osm_h = build_footprints(dist)
    parts, pskip = build_parts(fps)
    src = f"Overture Maps {RELEASE} buildings (OpenStreetMap geometry only)"
    meta, _ = wrap(None, src, {"frame": {"coords": "local metres", "winding": "outer CCW on a north-up map (negative shoelace in raw x,z), holes CW"}})
    n1 = write_json(frame.CACHE / "footprints.json", meta, fps)
    n2 = write_json(frame.CACHE / "building-parts.json", meta, parts)

    roads, rails, conns, sdrop = build_segments()
    width_note = {"widthRule": "osm width (Overture width_rules) if tagged; else lanes x 3.3 m (Overture carries no lane counts, so lanes is always null); else class default",
                  "classDefaultsM": {k: {"twoWay": v[0], "oneWay": v[1]} for k, v in CLASS_WIDTH.items()} | {"*_link": {"twoWay": LINK_WIDTH[0], "oneWay": LINK_WIDTH[1]}},
                  "connectors": "top-level connectors[i] = Overture connector id; item.connectors = [[i, at]] with at 0..1 along the full (unclipped) Overture segment; segments sharing i meet there",
                  "defaults": SEG_DEFAULTS | {"note": "a field missing from an item holds this value; lanes is always null (Overture carries no OSM lane counts)"},
                  "simplifyM": STREET_SIMPLIFY_M, "oneway": "from Overture access_restrictions (denied + heading, no mode qualifier); forward = digitised direction",
                  "droppedNonOsm": dict(sdrop)}
    meta, _ = wrap(None, f"Overture Maps {RELEASE} transportation/segment (OpenStreetMap only)", width_note)
    n3 = write_json(frame.OUT / "streets.json", meta, roads, {"connectors": conns})
    meta, _ = wrap(None, f"Overture Maps {RELEASE} transportation/segment subtype rail (OpenStreetMap only)",
                   {"connectors": "indices into streets.json connectors", "defaults": SEG_DEFAULTS})
    n4 = write_json(frame.OUT / "rail.json", meta, rails)

    lu, lucount = build_landuse(args.simplify)
    meta, _ = wrap(None, f"Overture Maps {RELEASE} base land_use, water, land, infrastructure (OpenStreetMap only)",
                   {"simplifyM": args.simplify, "defaults": LU_DEFAULTS | {"note": "a field missing from an item holds this value"},
                    "geometry": "outline+holes (polygon), points (line) or point"})
    n5 = write_json(frame.OUT / "landuse.json", meta, lu)

    sh, shmeta = build_shoreline()
    meta, _ = wrap(None, "NOAA National Geodetic Survey, Continually Updated Shoreline Product, East Florida archive 2026-10-22",
                   {"sourceUrl": shmeta.get("source"), "sourceSha256": shmeta.get("source_archive_sha256"),
                    "simplifyM": 0.5, "release": "2026-10-22"},
                   license_="NOAA NGS CUSP: no constraints; credit NOAA National Geodetic Survey")
    n6 = write_json(frame.OUT / "shoreline.json", meta, sh)

    # ---- report
    print("\nFiles:")
    for p, n in [(frame.CACHE / "footprints.json", n1), (frame.CACHE / "building-parts.json", n2),
                 (frame.OUT / "streets.json", n3), (frame.OUT / "rail.json", n4), (frame.OUT / "landuse.json", n5),
                 (frame.OUT / "shoreline.json", n6)]:
        print(f"  {p.relative_to(frame.ROOT)}  {n / 1e6:.2f} MB")
    if n3 + n5 > 6e6:
        print(f"  WARNING streets+landuse {(n3 + n5) / 1e6:.2f} MB > 6 MB")
    print(f"\nFootprints: {len(fps)} (OSM geometry); parts {len(parts)} (skipped {dict(pskip)})")
    byd = defaultdict(lambda: [0, 0, 0])
    for f in fps:
        d = byd[f["district"]]
        d[0] += 1
        d[1] += f["osmHeight"] is not None
        d[2] += f["osmLevels"] is not None
    for k, (n, h, l) in sorted(byd.items()):
        print(f"  {k:13s} {n:5d}  osmHeight {h:5d}  osmLevels {l:5d}")
    print("  outer places:", Counter(f.get("place") for f in fps if f["district"] == "outer").most_common())
    print(f"  dropped non-OSM footprints: {dict(dropped)}; tall among them (>=20 m or >=6 floors): {len(tall)}")
    for t in sorted(tall, key=lambda t: -(t[1] or 0))[:10]:
        print("    ", t)
    print(f"  OSM footprints whose Overture height is non-OSM (osmHeight set null): {dict(non_osm_h)}")
    print(f"\nStreets: {len(roads)} items, rail {len(rails)}, connectors {len(conns)}; dropped non-OSM {dict(sdrop)}")
    print("  width sources:", Counter(r.get("widthSource", "class-default") for r in roads))
    print("  classes:", Counter(r["class"] for r in roads).most_common())
    print("  rail classes:", Counter((r["class"], r.get("name")) for r in rails).most_common(12))
    print(f"\nLand use: {len(lu)} items")
    print("  ", lucount.most_common(40))
    print(f"Shoreline: {len(sh)} items")
    street_coverage(roads)
    spot_checks(fps, parts)
    named = ["Lummus Park", "Flamingo Park", "Miami River", "Biscayne Bay", "Bayfront Park", "South Pointe Park"]
    print("\nNamed land use present:", {n: sum(1 for i in lu if i.get("name") == n) for n in named})


if __name__ == "__main__":
    sys.exit(main())
