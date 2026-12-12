"""#1335 AC10: island buildings south of the Miami sea -> assets/miami/buildings-beyond.json.

`buildings.json` keeps only footprints centred inside MIAMI_SEA (build.py; a test holds it). Key Biscayne and southern
Virginia Key lie south of the sea's wall, so their buildings go to their own file with the same schema plus
`beyondSea: true`, for the horizon (#1310) and Virginia Key (#1492) decisions. Nothing in the game reads it yet.

Footprints (switch: footprint_source.py, `--footprints osm`, the default):
    1. Overture Maps 2026-11-18.0 buildings with OpenStreetMap geometry (ways and multipolygon relations: the
       native extract has no relations), read for the two islands' bbox into .cache/overture-beyond/.
    2. The packet's native OSM extract of 2026-12-10 (handoff-2 `key-biscayne/features.geojson` and
       `virginia-key/features.geojson`, frame-checked) for ways Overture's snapshot lacks.
   A footprint is kept when its point-on-surface stands on Key Biscayne or Virginia Key (islands.py), its centre is
   outside the sea (the complement of build.py's rule, so no footprint is in both files) and its OSM id is not in
   buildings.json already.
Heights: lidar.py heights (NOAA 2021, class-6 P90 2 m in minus class-2 P50 in a 3-12 m ring, outlines moved by
--shift 0.25,0.75 while sampling), then build.py's fallbacks: OSM height, levels x 3.2 m + 1 m, an area estimate.
The LiDAR tiles the islands need are added to py/lidar-tiles.json from NOAA's tile min/max list.

    cd tools/miami/py && python3 beyond.py              # ~2 min cold (Overture scan, ~70 LiDAR tiles)
    python3 beyond.py --no-fetch                        # reuse the Overture cache (LiDAR tiles are cached anyway)
    python3 islands.py                                  # then: island tags and the register block
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter
from datetime import datetime, timezone

import requests
import shapely
from shapely.geometry import Polygon, box

import build
import footprint_source
import frame
import grid
import islands as isl_mod

ISLANDS = ("key-biscayne", "virginia-key")
OUT = isl_mod.BEYOND
CACHE_NAME = "overture-beyond"
NATIVE = {"key-biscayne": "key-biscayne/features.geojson", "virginia-key": "virginia-key/features.geojson"}
NATIVE_LICENSE = "ODbL-1.0, © OpenStreetMap contributors, native OSM extract of 2026-12-10 (research packet handoff-2)"
MINMAX_URL = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/minmax_fl2021_miami_dade_m10338.csv"
LEVEL_M = build.LEVEL_M
SHIFT = (0.25, 0.75)


def area_box(islands: isl_mod.Islands, pad: float = 60.0):
    """Local box around the two islands south of the sea's south wall (and a little over it)."""
    b = [islands.outline[i].bounds for i in ISLANDS]
    sz1 = frame.SEA_LOCAL[3]
    return (min(x[0] for x in b) - pad, sz1 - 100.0, max(x[2] for x in b) + pad, max(x[3] for x in b) + pad)


def lonlat_bbox(x0, z0, x1, z1):
    pts = [frame.local_to_lonlat(x, z) for x in (x0, x1) for z in (z0, z1)]
    return min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)


def overture_candidates(bbox_local, fetch: bool):
    import overture as ov
    import overture_fetch as of

    if fetch:
        of.fetch("buildings", "building", lonlat_bbox(*bbox_local), cache=CACHE_NAME)
    rows = of.load("buildings", "building", cache=CACHE_NAME).to_pylist()
    out, dropped = [], Counter()
    for r in rows:
        if not ov.is_osm_geometry(r):
            for s in ov.geom_sources(r):
                dropped[s["dataset"]] += 1
            continue
        gs = ov.geom_sources(r)
        osm = ov.osm_id(gs[0]["record_id"])
        hsrc = [s["dataset"] for s in r["sources"] if s.get("property") == "/properties/height"]
        height_from_osm = not hsrc or all(d == ov.OSM for d in hsrc)
        g = ov.to_local(shapely.from_wkb(r["geometry"]))
        for i, poly in enumerate(sorted(ov.polys(g), key=lambda p: -p.area)):
            poly = ov.oriented(poly.buffer(0) if not poly.is_valid else poly)
            for poly in ov.polys(poly):
                out.append({
                    "osm": osm, "part": i, "outline": ov.ring_out(poly.exterior.coords),
                    "holes": [ov.ring_out(h.coords) for h in poly.interiors],
                    "osmHeight": r.get("height") if height_from_osm else None, "osmLevels": r.get("num_floors"),
                    "name": ov.primary_name(r), "source": "overture",
                })
    return out, dropped


def native_candidates():
    """The packet's native OSM ways (packet-local, frame-checked), with their OSM tags where the packet kept them."""
    out = []
    for isl, rel in NATIVE.items():
        doc = frame.read_packet_collection(isl_mod.H2 / rel)
        for f in doc["features"]:
            p = f["properties"]
            if p.get("kind") != "building" or f["geometry"]["type"] != "Polygon":
                continue
            rings = f["geometry"]["coordinates"]
            poly = Polygon(rings[0], rings[1:])
            if not poly.is_valid:
                poly = shapely.make_valid(poly)
            import overture as ov

            for i, q in enumerate(sorted(ov.polys(poly), key=lambda q: -q.area)):
                q = ov.oriented(q)
                how = p.get("height_method") or ""
                out.append({
                    "osm": isl_mod.osm_of_url(p["geometry_source_url"]), "part": i,
                    "outline": ov.ring_out(q.exterior.coords), "holes": [ov.ring_out(h.coords) for h in q.interiors],
                    "osmHeight": p.get("height_m") if how == "OSM reported height" else None,
                    "osmLevels": round(p["height_m"] / LEVEL_M) if how.startswith("OSM building:levels") and p.get("height_m") else None,
                    "name": p.get("name") or None, "source": "osm-native-2026-12-10",
                })
    return out


def county_candidates(source):
    """Only with a written clearance (footprint_source): the packet's county island footprints for the two islands,
    as outlines alone (no county field is carried)."""
    doc = frame.read_packet_collection(isl_mod.ISLANDS_DIR / "island-buildings.geojson")
    out = []
    for f in doc["features"]:
        p = f["properties"]
        if p.get("island_id") not in ISLANDS or f["geometry"]["type"] != "Polygon":
            continue
        rings = f["geometry"]["coordinates"]
        poly = Polygon(rings[0], rings[1:])
        import overture as ov

        poly = ov.oriented(poly if poly.is_valid else shapely.make_valid(poly))
        for i, q in enumerate(ov.polys(poly)):
            out.append({"osm": None, "ref": f"c{p['id']}", "part": i, "outline": ov.ring_out(q.exterior.coords),
                        "holes": [ov.ring_out(h.coords) for h in q.interiors], "osmHeight": None, "osmLevels": None,
                        "name": None, "source": f"county ({source.clearance})"})
    return out


def ensure_lidar_tiles(boxes) -> int:
    """Adds the NOAA 10338 tiles that meet any of `boxes` (local) to py/lidar-tiles.json. Returns how many were added."""
    import lidar

    path = lidar.TILES_FILE
    doc = json.loads(path.read_text())
    mm = frame.CACHE / "lidar-minmax.csv"
    if not mm.exists():
        mm.parent.mkdir(parents=True, exist_ok=True)
        r = requests.get(MINMAX_URL, timeout=120)
        r.raise_for_status()
        mm.write_text(r.text)
    want = shapely.union_all([box(*b) for b in boxes])
    added = 0
    with open(mm, newline="") as f:
        rd = csv.reader(f)
        next(rd)
        for row in rd:
            name = row[0].strip().removesuffix(".copc.laz")
            if name in doc["tiles"]:
                continue
            e0, e1, n0 = float(row[1]), float(row[2]), float(row[3])
            n1 = float(row[4].split("np.float64(")[1].split(")")[0]) if "np.float64" in row[4] else float(row[4])
            x0, z1 = frame.utm_to_local(e0, n0)
            x1, z0 = frame.utm_to_local(e1, n1)
            if want.intersects(box(x0, z0, x1, z1)):
                doc["tiles"][name] = [round(e0, 2), round(n0, 2), round(e1, 2), round(n1, 2)]
                added += 1
    if added:
        doc["tiles"] = dict(sorted(doc["tiles"].items()))
        path.write_text(json.dumps(doc, indent=0))
        lidar.lidar_tile_index.cache_clear()
    return added


def pick_roof(f, h):
    """build.py's height rule for a footprint with no landmark: LiDAR first (unless OSM says it changed after 2021),
    then OSM height, levels x 3.2 m + 1 m, an area estimate."""
    lidar = h.get("roofM") if h.get("flag") != "no-roof-points" else None
    if lidar is not None and lidar > 0.5:
        osm_h = f.get("osmHeight")
        top = max(h.get("roofP99M") or 0, h.get("roofTopM") or 0, lidar)
        if osm_h and osm_h >= 30 and osm_h > lidar + 15 and top < 0.6 * osm_h:
            lv = f.get("osmLevels")
            if lv and 2.6 <= osm_h / lv <= 4.5:
                return osm_h, "osm-height", "estimated", f"changed after 2021: LiDAR roof {lidar:.1f} m, OSM {osm_h:.1f} m"
        return lidar, "lidar-2021", "measured", None
    if f.get("osmHeight"):
        return f["osmHeight"], "osm-height", "estimated", "no LiDAR roof; OSM height tag"
    if f.get("osmLevels"):
        return f["osmLevels"] * LEVEL_M + 1.0, "osm-levels", "estimated", f"no LiDAR roof; {f['osmLevels']} OSM levels"
    roof, why = build.estimate_height(Polygon(f["outline"]).area)
    return roof, "estimate", "estimated", f"no LiDAR roof, no OSM tag; {why}"


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    footprint_source.add_arguments(ap)
    ap.add_argument("--no-fetch", action="store_true", help="reuse the Overture cache (no scan)")
    ap.add_argument("--workers", type=int, default=None)
    args = ap.parse_args(argv)
    source = footprint_source.from_args(args)      # refuses county without a clearance, before anything else

    islands = isl_mod.Islands()
    shipped = json.loads((frame.OUT / "buildings.json").read_text())
    if shipped["meta"]["frame"]["miamiOrigin"] != list(frame.MIAMI_ORIGIN):
        raise SystemExit("buildings.json is in another frame: run reframe.py first")
    shipped_osm = {b["osm"] for b in shipped["items"]}
    sea = box(*frame.SEA_LOCAL)
    bbox = area_box(islands)

    counts = Counter()
    if source.name == "osm":
        ov_c, dropped = overture_candidates(bbox, not args.no_fetch)
        ov_ids = {c["osm"] for c in ov_c}
        nat = [c for c in native_candidates() if c["osm"] not in ov_ids]
        cands = ov_c + nat
        counts["droppedNonOsm"] = sum(dropped.values())
    else:
        cands = county_candidates(source)

    kept, seen = [], set()
    for c in cands:
        poly = Polygon(c["outline"], c["holes"])
        isl, _ = islands.at(poly)
        if isl not in ISLANDS:
            continue
        if c["osm"] and c["osm"] in shipped_osm:
            counts["alreadyShipped"] += 1
            continue
        if sea.contains(poly.centroid):
            counts["insideSea"] += 1
            continue
        key = (c["osm"] or c["ref"], c["part"])
        if key in seen:
            continue
        seen.add(key)
        c["island"] = isl
        c["id"] = f"ot-{c['osm'] or c['ref']}" + (f"-{c['part']}" if c["part"] else "")
        kept.append(c)
    kept.sort(key=lambda c: c["id"])

    # ---- heights
    import lidar

    pad = lidar.GROUND_RINGS[-1][1] + 5
    boxes = []
    for c in kept:
        xs = [p[0] for p in c["outline"]]
        zs = [p[1] for p in c["outline"]]
        boxes.append((min(xs) - pad, min(zs) - pad, max(xs) + pad, max(zs) + pad))
    added = ensure_lidar_tiles(boxes)
    print(f"{len(kept)} footprints; {added} LiDAR tiles added to the index", file=sys.stderr)
    fp_path = frame.CACHE / "beyond-footprints.json"
    h_path = frame.CACHE / "beyond-heights.json"
    fp_path.write_text(json.dumps([{"id": c["id"], "outline": c["outline"], "holes": c["holes"]} for c in kept]))
    import os

    lidar.cmd_heights(argparse.Namespace(footprints=str(fp_path), out=str(h_path), shift=f"{SHIFT[0]},{SHIFT[1]}",
                                         resolution=lidar.DEFAULT_RES, workers=args.workers or os.cpu_count() or 4,
                                         fetch_workers=6))
    heights = json.loads(h_path.read_text())

    out = []
    src_count = Counter()
    for c in kept:
        h = heights.get(c["id"]) or {}
        roof, src, conf, note = pick_roof(c, h)
        rec = {"id": c["id"], "osm": c["osm"], "footprintSource": "osm", "district": "outer", "place": c["island"],
               "outline": build.world(c["outline"]), "roofM": round(roof, 2), "roofSource": src, "roofConfidence": conf}
        if c["holes"]:
            rec["holes"] = [build.world(hole) for hole in c["holes"]]
        rec["groundNavd88"] = round(h["groundNavd88"], 2) if h.get("groundNavd88") is not None else None
        flags = [x for x in (h.get("flags") or []) if x]
        top = h.get("roofTopM")
        if src == "lidar-2021" and top and top > max(roof * 1.5, roof + 20):
            flags.append("tower-in-podium")
        if src == "lidar-2021" and flags:
            rec["lidarFlags"] = flags
            if ("multi-level" in flags or "tower-in-podium" in flags) and top:
                rec["roofTopM"] = round(top, 2)
        if c.get("name"):
            rec["name"] = c["name"]
        if c.get("osmLevels"):
            rec["levels"] = c["osmLevels"]
        if c["source"] != "overture":
            rec["outlineSource"] = c["source"]
        rec["beyondSea"] = True
        out.append(rec)
        src_count[src] += 1
        counts["native" if c["source"].startswith("osm-native") else "overture" if c["source"] == "overture" else "county"] += 1
        counts["relations"] += bool(c["osm"] and c["osm"].startswith("r"))
    grid.stamp(out)
    isl_mod.stamp(out, islands)
    isl_mod.post_2021(out)

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    import overture_fetch as of

    meta = {
        "generated": now,
        "description": "Island buildings centred south of MIAMI_SEA (Key Biscayne, southern Virginia Key): the same "
                       "schema as buildings.json plus beyondSea. Not read by the game yet (#1310, #1492).",
        "frame": {
            "origin": "Ocean Drive and 5th Street", "originLonLat": list(frame.ORIGIN_LON_LAT),
            "originUtm17n": [frame.ORIGIN_E, frame.ORIGIN_N], "miamiOrigin": list(frame.MIAMI_ORIGIN),
            "rule": "world = (UTM_E - originE, originN - UTM_N) + miamiOrigin; x east, z south, metres",
        },
        "footprints": source.meta(),
        "overtureRelease": of.RELEASE,
        "sources": {
            "footprints": f"ODbL-1.0, © OpenStreetMap contributors, via Overture Maps {of.RELEASE}; {NATIVE_LICENSE} "
                          "where Overture lacks the way (outlineSource osm-native-2026-12-10)",
            "heights": "NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (CC0), class-6 roof P90 minus class-2 ground P50",
            "lidarShift": "OSM outlines moved 0.25 m east and 0.75 m south while sampling only",
        },
        "beyondSea": "footprint centre outside MIAMI_SEA (local x -8100..860, z -2200..3400); buildings.json holds the rest",
        "levelM": LEVEL_M,
        "counts": {**{k: v for k, v in sorted(counts.items())}, "buildings": len(out),
                   "heightSources": dict(src_count.most_common()),
                   "byIsland": dict(sorted(Counter(r["island"] for r in out).items()))},
    }
    if source.name != "osm":
        meta["sources"]["footprints"] = f"county footprints under written permission {source.clearance}"
    build.write(OUT, {"meta": meta, "items": out, "parts": []})
    print(json.dumps(meta["counts"], indent=1))
    print(f"wrote {OUT.relative_to(frame.ROOT)} ({OUT.stat().st_size / 1e6:.2f} MB); now run islands.py")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
