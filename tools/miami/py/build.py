"""Join the MI0 pieces into the shipping data (docs/MIAMI-ISLAND.md section 6).

Inputs (all clean sources):
    .cache/footprints.json        OSM footprints via Overture (overture.py)
    .cache/building-parts.json    OSM building parts via Overture (overture.py)
    .cache/heights.json           NOAA 2021 LiDAR roof heights per footprint (lidar.py heights)
    .cache/part-heights.json      the same for building parts
    .cache/overture/.../places    Overture places (CDLA-Permissive-2.0): only used to pick a landmark's footprint
    .cache/landmarks.json         facts from the packet CSVs, packet-local metres (landmarks.py)
    py/msl.json                   NOAA Virginia Key datums, when they could be looked up
Outputs:
    assets/miami/buildings.json   every building with outline (world metres), roof height and its provenance
    assets/miami/landmarks.json   the same file with the matched footprint and position filled in
    assets/miami/meta.json        frame, sources, counts
    docs/miami/approximations.md  the approximations register

Height rule per footprint, first that applies:
    1. LiDAR 2021 roof (class-6 P90 inside, class-2 P50 ring) when it found roof points, unless the building
       changed after 2021 (OSM height 15 m or more above the LiDAR roof, or a matched landmark's published height
       far above it): then the published or OSM height.
    2. A matched landmark's published / planned height.
    3. OSM height tag (real OSM tags only; Overture's USGS/Microsoft substitutes were already dropped).
    4. OSM building:levels x 3.2 m + 1 m.
    5. An area-based estimate.
Run: cd tools/miami/py && python3 build.py
"""
from __future__ import annotations

import json
import math
import re
import sys
from collections import Counter
from datetime import datetime, timezone

from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

import footprint_source
import frame
import grid
import handfix
import islands
import lidar_trace

CACHE = frame.CACHE
OUT = frame.OUT
DOCS = frame.DOCS
LEVEL_M = 3.2
OSM_LICENSE = "ODbL-1.0, © OpenStreetMap contributors, via Overture Maps 2026-11-18.0"

# South Beach landmarks have no site point in the packet (and the county one can't ship): they are located by
# an Overture place (name, house number) and then the OSM footprint that holds it.
PLACE_HINTS = {
    "clevelander": ("clevelander", "1020"),
    "breakwater": ("breakwater", "940"),
    "colony": ("colony hotel", "736"),
    "carlyle": ("the carlyle", "1250"),
    "cardozo": ("cardozo", "1300"),
    "avalon": ("avalon hotel", "700"),
    "victor": ("hotel victor", "1144"),
    "essex-house": ("essex house", "1001"),
    "casa-casuarina": ("villa casa casuarina", "1116"),
    "tides": ("tides hotel", "1220"),
    "park-central": ("park central", "640"),
    "leslie": ("leslie hotel", "1244"),
    "delano": ("delano miami beach", "1685"),
    "abbey-brewing": ("abbey brewing", "1115"),       # nightlife venues MI0 left pending (#1334, nightlife.py)
    "bodega-south-beach": ("bodega taqueria", "1220"),
    "national": ("national hotel", "1677"),
    "raleigh": ("raleigh hotel", "1775"),
    "webster": ("the webster", "1220"),
    "kent": ("kent hotel", "1131"),
    "marlin": ("marlin hotel", "1200"),
    "beacon": ("beacon", "720"),
    "congress": ("congress hotel", "1036"),
    "mangos": ("mango's tropical", "900"),
    "m2": ("club m2", "1235"),
    "twist": ("twist", "1057"),
    "palace": ("palace bar", "1052"),
    "kill-your-idol": ("kill your idol", "222"),
    "lost-weekend": ("lost weekend", "218"),
    "clevelander-beach-club": ("clevelander", "1020"),
    "club-deuce": ("club deuce", "222"),
}
# Landmarks with no clean point, located by the OSM footprint's own name.
NAME_HINTS = {
    "icon-brickell-north-tower": "Icon Brickell North Tower",
    "icon-brickell-south-tower": "Icon Brickell South Tower",
    "icon-brickell-viceroy": "Icon Brickell",
    "brickell-city-centre": "Brickell City Centre",
}


def load(path):
    with open(path) as f:
        return json.load(f)


def items(d):
    return d["items"] if isinstance(d, dict) and "items" in d else d


def poly_of(rec):
    return Polygon(rec["outline"], rec.get("holes") or [])


def world(pts):
    ox, oz = frame.MIAMI_ORIGIN
    return [[round(x + ox, 2), round(z + oz, 2)] for x, z in pts]


def estimate_height(area):
    """Area-based placeholder for a footprint with no measurement or tag (sheds, kiosks, new small buildings)."""
    if area < 40:
        return 3.0, "area < 40 m²: shed or kiosk, 3 m"
    if area < 150:
        return 4.5, "area < 150 m²: one storey, 4.5 m"
    if area < 600:
        return 7.0, "area < 600 m²: two storeys, 7 m"
    return 10.0, "area ≥ 600 m²: three storeys, 10 m"


def load_places():
    """Overture place points with name and address (only used to pick a footprint)."""
    try:
        import overture_fetch as of
        from shapely import wkb
    except Exception:
        return []
    try:
        t = of.load("places", "place")
    except Exception:
        return []
    out = []
    for r in t.select(["names", "geometry", "addresses"]).to_pylist():
        nm = ((r["names"] or {}).get("primary") or "").lower()
        addr = (((r["addresses"] or [{}])[0] or {}).get("freeform") or "").lower()
        g = wkb.loads(r["geometry"])
        x, z = frame.lonlat_to_local(g.x, g.y)
        out.append((nm, addr, x, z))
    return out


def main(argv=None):
    source, _ = footprint_source.parse(sys.argv[1:] if argv is None else argv)
    if source.name != "osm":
        # The switch is one place (footprint_source.py); beyond.py reads the county layer under a clearance. MI0's
        # mainland and island footprints come from overture.py's OSM step, which has no county loader yet.
        raise SystemExit(f"--footprints {source.name}: build.py takes MI0's footprints from overture.py (OSM); a county "
                         "loader for it is not written yet (beyond.py has one for the islands south of the sea)")
    fps = items(load(CACHE / "footprints.json"))
    # The bbox read keeps footprints that only touch the Miami sea; keep those whose centre is inside it.
    sx0, sz0, sx1, sz1 = frame.SEA_LOCAL
    n0 = len(fps)
    fps = [f for f in fps if sx0 < poly_of(f).centroid.x < sx1 and sz0 < poly_of(f).centroid.y < sz1]
    print(f"{n0 - len(fps)} footprints centred outside the Miami sea dropped", file=sys.stderr)
    parts = items(load(CACHE / "building-parts.json"))
    heights = load(CACHE / "heights.json")
    pheights = load(CACHE / "part-heights.json") if (CACHE / "part-heights.json").exists() else {}
    lm_doc = load(CACHE / "landmarks.json")
    landmarks = lm_doc["items"]
    # The county 2015 model height is county-derived: it stays in the local cross-check file, never in assets.
    xc_path = CACHE / "landmark-crosscheck.json"
    xc = load(xc_path) if xc_path.exists() else {}
    for lm in landmarks:
        if "county2015RoofPartM" in lm:
            v = lm.pop("county2015RoofPartM")
            if v is not None:
                entry = xc.setdefault(lm["key"], {}) if isinstance(xc, dict) else {}
                if isinstance(entry, dict):
                    entry["county2015RoofPartM"] = v
    if isinstance(xc, dict):
        xc_path.write_text(json.dumps(xc, indent=1))
    lm_doc["meta"]["description"] = re.sub(r"[^.]*county[^.]*\.\s*", "", lm_doc["meta"].get("description", ""), flags=re.I)
    msl = load(frame.TOOL / "py" / "msl.json") if (frame.TOOL / "py" / "msl.json").exists() else None

    polys = [poly_of(f) for f in fps]
    tree = STRtree(polys)
    by_id = {f["id"]: i for i, f in enumerate(fps)}
    part_polys = [poly_of(p) for p in parts]
    part_tree = STRtree(part_polys)

    def footprint_at(x, z, max_d=15.0):
        p = Point(x, z)
        hits = [i for i in tree.query(p) if polys[i].contains(p)]
        if hits:
            return min(hits, key=lambda i: polys[i].area), 0.0
        near = tree.query(p.buffer(max_d))
        if len(near) == 0:
            return None, None
        i = min(near, key=lambda i: polys[i].distance(p))
        d = polys[i].distance(p)
        return (i, d) if d <= max_d else (None, None)

    def part_at(x, z, max_d=10.0):
        p = Point(x, z)
        hits = [i for i in part_tree.query(p) if part_polys[i].contains(p)]
        if hits:
            return min(hits, key=lambda i: part_polys[i].area), 0.0
        near = part_tree.query(p.buffer(max_d))
        if len(near) == 0:
            return None, None
        i = min(near, key=lambda i: part_polys[i].distance(p))
        d = part_polys[i].distance(p)
        return (i, d) if d <= max_d else (None, None)

    # ---- landmarks -> footprints -------------------------------------------------------------------------
    places = load_places()
    lm_by_fp: dict[int, dict] = {}
    unresolved = []
    shared_notes = []
    for lm in landmarks:
        key = lm["key"]
        lm.pop("buildingId", None)
        lm.pop("partId", None)
        fi = None
        how = None
        pre = lm.pop("civicBuildingId", None)   # civic rows name their footprint (codex_civic.py)
        preset = lm.pop("presetBuildingId", None)   # so do the South Beach additions (codex_sb_landmarks.py, #1333)
        pre = pre or preset
        preset_site = lm.pop("presetSite", None)    # ...or a point: lifeguard stations, Ocean Rescue HQ, Española Way
        part_pre = lm.pop("civicPartId", None)
        lm.pop("outlineSite", None)
        if preset_site and not pre:
            lm["buildingId"], lm["locatedBy"] = None, preset_site["locatedBy"]
            lm["site"], lm["siteSource"] = preset_site["xz"], preset_site["source"]
            continue
        if pre and pre in by_id:
            fi, how = by_id[pre], (lm.pop("locatedByPreset", None)
                                   or "Codex civic research (OSM footprint named by the 5a footprint packet)")
            if part_pre:
                lm["partId"] = part_pre
        elif lm.get("site"):
            x, z = lm["site"]
            if lm.get("siteSource") == "lidar-roof-sample":
                pi, d = part_at(x, z)
                if pi is not None:
                    lm["partId"] = parts[pi]["id"]
            fi, d = footprint_at(x, z, 12.0)
            how = f"{lm['siteSource']} point, {'inside' if d == 0 else f'{d:.1f} m from'} the footprint" if fi is not None else None
        elif key in PLACE_HINTS:
            name, num = PLACE_HINTS[key]
            cands = [p for p in places if name in p[0] and p[1].startswith(num)]
            if cands:
                _, _, x, z = cands[0]
                fi, d = footprint_at(x, z, 12.0)
                if fi is not None:
                    how = f"Overture place '{name}' at no. {num}, {'inside' if d == 0 else f'{d:.1f} m from'} the footprint"
        elif key in NAME_HINTS:
            want = NAME_HINTS[key]
            hits = [i for i, f in enumerate(fps) if (f.get("name") or "") == want]
            if hits:
                fi = max(hits, key=lambda i: polys[i].area)
                how = f"OSM footprint named '{want}'"
        if fi is None:
            unresolved.append(key)
            lm["buildingId"] = None
            lm["locatedBy"] = None
            continue
        f = fps[fi]
        lm["buildingId"] = f["id"]
        lm["locatedBy"] = how
        # Ship the footprint's position; the CVU point, Overture place or LiDAR sample only located it.
        c = polys[fi].representative_point() if not polys[fi].centroid.within(polys[fi]) else polys[fi].centroid
        lm["site"] = [round(c.x, 2), round(c.y, 2)]
        lm["siteSource"] = "osm-footprint"
        # A tower row claims its footprint; nightlife venues inside a hotel don't replace the hotel.
        if lm.get("appearance") in ("omit", "cleared-lot"):
            shared_notes.append((key, f["id"], f"appearance {lm['appearance']}: the footprint keeps its 2021 building; "
                                               "the landmark does not claim it"))
            continue
        if fi in lm_by_fp:
            shared_notes.append((key, f["id"], f"shares this footprint with {lm_by_fp[fi]['key']}"))
        if fi not in lm_by_fp or lm.get("kind") in ("tower", "hotel", "public", "complex"):
            if fi not in lm_by_fp or lm_by_fp[fi].get("kind") == "nightlife":
                lm_by_fp[fi] = lm

    # ---- heights ------------------------------------------------------------------------------------------
    out = []
    counts = {}
    register_est = []
    register_changed = []
    register_flags = []
    conflicts = []
    for i, f in enumerate(fps):
        h = heights.get(f["id"]) or {}
        lm = lm_by_fp.get(i)
        lidar = h.get("roofM") if h.get("flag") != "no-roof-points" else None
        pub = None
        if lm:
            pub = lm.get("publishedHeightM") or lm.get("plannedHeightM")
        roof = src = conf = note = None
        if lidar is not None and lidar > 0.5:
            roof, src, conf = lidar, "lidar-2021", "measured"
            osm_h = f.get("osmHeight")
            top = max(h.get("roofP99M") or 0, h.get("roofTopM") or 0, lidar)
            # Only when even the highest LiDAR roof is far below: a podium with a tower, a spire or a crown in the
            # OSM tag is not a change.
            if osm_h and osm_h >= 30 and osm_h > lidar + 15 and top < 0.6 * osm_h:
                lv = f.get("osmLevels")
                if lv and 2.6 <= osm_h / lv <= 4.5:
                    roof, src, conf = osm_h, "osm-height", "estimated"
                    note = f"changed after 2021: LiDAR roof {lidar:.1f} m, OSM {osm_h:.1f} m over {lv} levels"
                else:
                    conflicts.append((f["id"], f.get("name"), f"kept LiDAR {lidar:.1f} m; OSM says {osm_h:.1f} m"
                                      + (f" over {lv} levels" if lv else " with no level count")))
            newer = lm and (lm.get("appearance") in ("future-complete", "construction")
                            or (lm.get("yearBuilt") or 0) >= 2021)
            if pub and newer and pub > top + 20:
                is_planned = not lm.get("publishedHeightM")
                roof, src, conf = pub, "planned" if is_planned else "published", "published"
                note = f"changed after 2021: LiDAR roof {lidar:.1f} m, {src} height {pub:.1f} m ({lm['key']})"
            if note:
                register_changed.append((f["id"], f.get("name"), note))
        elif pub:
            is_planned = not lm.get("publishedHeightM")
            roof, src, conf = pub, "planned" if is_planned else "published", "published"
            note = f"no LiDAR roof; {src} height of landmark {lm['key']}"
        elif f.get("osmHeight"):
            roof, src, conf = f["osmHeight"], "osm-height", "estimated"
            note = "no LiDAR roof; OSM height tag"
        elif f.get("osmLevels"):
            roof, src, conf = f["osmLevels"] * LEVEL_M + 1.0, "osm-levels", "estimated"
            note = f"no LiDAR roof; {f['osmLevels']} OSM levels × {LEVEL_M} m + 1 m"
        else:
            roof, why = estimate_height(f.get("areaM2") or polys[i].area)
            src, conf = "estimate", "estimated"
            note = f"no LiDAR roof, no OSM tag; {why}"
        if conf == "estimated":
            register_est.append((f["id"], f.get("district"), f.get("name"), round(roof, 2), src, note))
        counts[src] = counts.get(src, 0) + 1
        rec = {
            "id": f["id"],
            "osm": f["osm"],
            "footprintSource": "osm",
            "district": f["district"],
            "outline": world(f["outline"]),
            "roofM": round(roof, 2),
            "roofSource": src,
            "roofConfidence": conf,
        }
        if f.get("holes"):
            rec["holes"] = [world(hole) for hole in f["holes"]]
        if f.get("place"):
            rec["place"] = f["place"]
        if h.get("groundNavd88") is not None:
            rec["groundNavd88"] = round(h["groundNavd88"], 2)
        flags = [x for x in (h.get("flags") or ([h["flag"]] if h.get("flag") else [])) if x]
        top = h.get("roofTopM")
        if src == "lidar-2021" and top and top > max(roof * 1.5, roof + 20):
            flags.append("tower-in-podium")
        if src == "lidar-2021" and flags:
            rec["lidarFlags"] = flags
            if ("multi-level" in flags or "tower-in-podium" in flags) and h.get("roofTopM"):
                rec["roofTopM"] = round(h["roofTopM"], 2)
            register_flags.append((f["id"], f.get("name"), ",".join(flags), round(roof, 2), h.get("roofTopM")))
        if f.get("name"):
            rec["name"] = f["name"]
        if f.get("osmLevels"):
            rec["levels"] = f["osmLevels"]
        if lm:
            rec["landmark"] = lm["key"]
        out.append(rec)

    # Building parts: shafts and tiers as OSM draws them, with their own LiDAR roofs.
    part_out = []
    part_missing = []
    for p in parts:
        h = pheights.get(p["id"]) or {}
        lidar = h.get("roofM") if h.get("flag") != "no-roof-points" else None
        if lidar is not None and lidar > 0.5:
            roof, src, conf = lidar, "lidar-2021", "measured"
        elif p.get("height"):
            roof, src, conf = p["height"], "osm-height", "estimated"
        elif p.get("levels"):
            roof, src, conf = p["levels"] * LEVEL_M + 1.0, "osm-levels", "estimated"
        else:
            roof, src, conf = None, None, None
            part_missing.append(p["id"])
        rec = {"id": p["id"], "osm": p["osm"], "buildingId": p.get("buildingId"), "outline": world(p["outline"])}
        if roof is not None:
            rec.update(roofM=round(roof, 2), roofSource=src, roofConfidence=conf)
        if p.get("minHeight"):
            rec["minHeightM"] = p["minHeight"]
        if p.get("levels"):
            rec["levels"] = p["levels"]
        if p.get("name"):
            rec["name"] = p["name"]
        part_out.append(rec)

    # Hand fixes from the LiDAR roof plan (py/handfix.json): the Clevelander's outline, tower shafts as parts.
    handfix.apply_overrides(out, part_out)
    # F1 (#1569): each building's owner point and 64 m cell, after the hand fixes (they redraw outlines).
    grid.stamp(out)
    # #1335: the island each building stands on, and the island buildings that changed after the 2021 LiDAR.
    islands.stamp(out)
    islands.post_2021(out)
    # #1337: the committed LiDAR traces stay (lidar_trace.py --check says whether they still fit the new OSM footprints).
    traces, trace_meta = lidar_trace.carry()
    out += traces

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    frame_meta = {
        "origin": "Ocean Drive and 5th Street",
        "originLonLat": list(frame.ORIGIN_LON_LAT),
        "originUtm17n": [frame.ORIGIN_E, frame.ORIGIN_N],
        "miamiOrigin": list(frame.MIAMI_ORIGIN),
        "rule": "world = (UTM_E - originE, originN - UTM_N) + miamiOrigin; x east, z south, metres",
    }
    sources = {
        "footprints": OSM_LICENSE,
        "heights": "NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (CC0), class-6 roof P90 minus class-2 ground P50",
        "lidarShift": "OSM outlines moved 0.25 m east and 0.75 m south (the measured offset of the NAD83(2011) LiDAR) while sampling only",
        "landmarkLocator": "Overture Maps places (CDLA-Permissive-2.0), used only to pick a footprint",
    }
    if handfix.load_handfix():
        sources["handFixes"] = handfix.HANDFIX_SOURCE
    if traces:
        sources["lidarTraces"] = lidar_trace.SOURCE
    counts = dict(Counter(b["roofSource"] for b in out).most_common())    # after post_2021's re-sourced roofs
    write(OUT / "buildings.json", {"meta": {"generated": now, "frame": frame_meta, "sources": sources,
                                             "footprints": source.meta(), "levelM": LEVEL_M, "counts": counts,
                                             **({"lidarTraces": trace_meta} if trace_meta else {})},
                                   "items": out, "parts": part_out})
    lm_doc["meta"]["matched"] = now
    lm_doc["meta"]["frame"] = "world metres (local + MIAMI_ORIGIN), x east, z south"
    ship = json.loads(json.dumps(lm_doc))
    for lm in ship["items"]:
        if lm.get("site"):
            lm["site"] = world([lm["site"]])[0]
        for sh in lm.get("shafts") or []:
            if sh.get("site"):
                sh["site"] = world([sh["site"]])[0]
    write(OUT / "landmarks.json", ship, pretty=True)
    meta = {
        "generated": now,
        "frame": frame_meta,
        "mslNavd88": msl,
        "sources": {
            **sources,
            "streets": OSM_LICENSE,
            "landuse": OSM_LICENSE,
            "shoreline": "NOAA NGS Continually Updated Shoreline Product, East Florida archive 2026-10-22",
            "landmarks": f"Research packet {frame.PACKET_COMMIT[:7]} landmark CSVs (public facts: CVU, developer and "
                         "operator pages, NOAA LiDAR roof samples). County-derived fields excluded.",
        },
        "counts": {"buildings": len(out), "parts": len(part_out), "landmarks": len(landmarks),
                   "heightSources": counts, "landmarksUnresolved": unresolved,
                   **({"lidarTraces": len(traces)} if traces else {})},
    }
    write(OUT / "meta.json", meta, pretty=True)
    spots = spot_checks(out, part_out, landmarks)
    write_register(register_est, register_changed, register_flags, landmarks, unresolved, msl, counts, now, spots,
                   conflicts, shared_notes, part_missing)
    islands.report()                               # the island block of the register (#1335), from what was written
    print(json.dumps(meta["counts"], indent=1))


SPOTS = [
    # name, landmark key, field, expected, tolerance, note
    ("Clevelander main roof", "clevelander", "roofM", 20.53, 0.5, "packet LiDAR on the county roof part"),
    ("Breakwater main roof", "breakwater", "roofM", 15.78, 0.5, "packet LiDAR"),
    ("Carlyle roof", "carlyle", "roofM", 16.07, 0.5, "packet LiDAR; OSM outline differs from the county part"),
    ("Miami Tower roof", "miami-tower", "roofM", 184.10, 0.5, "county model roof part (bound); architectural top 190.5"),
    ("Four Seasons upper roof", "four-seasons", "roofTopM", 236.735, 0.5, "polygon holds the podium too: top level"),
    ("Panorama roof", "panorama-tower", "roofM", 252.04, 0.5, "packet LiDAR"),
    ("Park Central roof", "park-central", "roofM", 22.23, 0.5, "handoff-2 supplement, way 255394411 (#1240 builds to it)"),
    ("Delano main mass roof", "delano", "roofM", 46.01, 0.5, "handoff-2 supplement, way 263592326 (#1263 builds to it)"),
    ("Congress roof", "congress", "roofM", 12.00, 0.5, "handoff-2 supplement, way 380875534 (#1250 builds to it)"),
    ("Brickell City Centre Rise", "brickell-city-centre-rise", "part", 158.28, 0.5, "OSM part P90 vs packet 6x6 m window"),
    ("Brickell City Centre EAST", "brickell-city-centre-east", "part", 156.06, 0.5, "OSM part P90 vs packet 6x6 m window"),
    ("Brickell City Centre Reach", "brickell-city-centre-reach", "part", 158.36, 0.5, "OSM part P90 vs packet 6x6 m window"),
]
POSITIONS = [
    # name, landmark key, packet anchor (local), note
    ("Clevelander position", "clevelander", (98.37, -673.52), "anchor is a county roof-part centroid; OSM draws the hotel as one L-shaped polygon"),
    ("Breakwater position", "breakwater", (84.30, -589.34), ""),
    ("Miami Tower position", "miami-tower", (-5959.72, 313.20), "county polygon spans three OSM footprints"),
]


KNOWN_MISSES = {
    "Brickell City Centre Rise": "the OSM part's P90 roof is 0.6 m above the packet's 6×6 m roof window. MI8 builds the "
                                 "shaft to the window value (158.28 m, NOAA LiDAR) kept in landmarks.json.",
    "Brickell City Centre EAST": "the OSM part holds a rooftop element up to about 166 m (P99) above the 156.06 m roof "
                                 "window, so its P90 is 5 m high. MI8 builds the shaft to the window value.",
    "Clevelander position": "the packet anchor is the centre of one county roof part, and it sits on the open pool "
                            "deck (LiDAR ground at 0.7 m; the nearest roof point of any height is 4.9 m away). OSM's "
                            "L-shaped outline was 5.2 m from it and about 3 m west of the LiDAR roof; the hand fix "
                            "from the LiDAR roof plan (handfix.py, `outlineSource: lidar-2021-hand`) moves the west "
                            "wing onto the roof, but the anchor stays about 5 m from the edge because there is no "
                            "roof nearer. Roof height agrees (+0.17 m).",
    "Miami Tower position": "the county roof part spans three OSM footprints (the tower and its garage blocks); their "
                            "union is 2.4 m from the anchor and the tower polygon's edge 1.9 m. Same building.",
}


def spot_checks(buildings, parts, landmarks):
    by_b = {b["id"]: b for b in buildings}
    by_p = {p["id"]: p for p in parts}
    lms = {lm["key"]: lm for lm in landmarks}
    res = []
    for name, key, field, exp, tol, note in SPOTS:
        lm = lms.get(key) or {}
        if field == "part":
            got = (by_p.get(lm.get("partId")) or {}).get("roofM")
        else:
            b = by_b.get(lm.get("buildingId")) or {}
            got = b.get(field) if field != "roofTopM" else (b.get("roofTopM") or b.get("roofM"))
        err = None if got is None else round(got - exp, 2)
        res.append((name, exp, got, err, err is not None and abs(err) <= tol, note))
    ox, oz = frame.MIAMI_ORIGIN
    for name, key, (ax, az), note in POSITIONS:
        b = by_b.get((lms.get(key) or {}).get("buildingId"))
        if not b:
            res.append((name, "3 m", None, None, False, "not located"))
            continue
        poly = Polygon(b["outline"])
        p = Point(ax + ox, az + oz)
        dc = round(poly.centroid.distance(p), 2)
        de = round(poly.distance(p), 2)
        res.append((name, "centroid ≤ 3 m", f"centroid {dc} m, edge {de} m", dc, dc <= 3.0, note))
    return res


def write(path, obj, pretty=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w") as f:
        if pretty:
            json.dump(obj, f, indent=1, ensure_ascii=False)
        elif "items" in obj and isinstance(obj["items"], list):
            f.write('{"meta":' + json.dumps(obj["meta"], ensure_ascii=False) + ',\n"items":[\n')
            f.write(",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in obj["items"]))
            f.write("\n]")
            for k, v in obj.items():
                if k not in ("meta", "items"):
                    f.write(f',\n"{k}":[\n')
                    f.write(",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v))
                    f.write("\n]")
            f.write("}\n")
        else:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        if pretty:
            f.write("\n")


def md(s):
    return (s or "").replace("|", "\\|")


def spot_lines(spots):
    """The Spot checks section of the register (also patched in place by handfix.py apply)."""
    L = []
    L.append("## Spot checks (spec section 6)")
    L.append("")
    L.append("Built from the shipping data (OSM outlines, our LiDAR heights). Tolerance: roof within 0.5 m of a LiDAR "
             "value, position within 3 m. `tools/miami/src/miami-data.test.ts` runs every row: a row that fails must "
             "be listed under **Known spot-check misses** below with its reason, or the test fails.")
    L.append("")
    L.append("| Check | Expected | Built | Error | Pass | Note |")
    L.append("| --- | ---: | ---: | ---: | --- | --- |")
    for name, exp, got, err, ok, note in spots:
        L.append(f"| {name} | {exp} | {got} | {err} | {'yes' if ok else '**no**'} | {md(note)} |")
    L.append("")
    L.append("### Known spot-check misses")
    L.append("")
    for name, why in KNOWN_MISSES.items():
        L.append(f"- **{name}:** {why}")
    L.append("")
    return L


def write_register(est, changed, flags, landmarks, unresolved, msl, counts, now, spots, conflicts, shared, part_missing):
    L = []
    L.append("# Miami approximations register")
    L.append("")
    L.append(f"Generated by `tools/miami/py/build.py` ({now}); the MI0 part is rewritten on every run. Later phases add "
             "their own approximations under **Phase notes** at the end (kept by hand, below the generated part). "
             "Spec: [docs/MIAMI-ISLAND.md](../MIAMI-ISLAND.md) section 6. A unit test fails if a building with "
             "`roofConfidence: 'estimated'` is missing here.")
    L.append("")
    L.append("## Summary")
    L.append("")
    L.append("| Height source | Buildings |")
    L.append("| --- | ---: |")
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        L.append(f"| {k} | {v} |")
    L.append("")
    L.extend(spot_lines(spots))
    L.append("## Frame and datum")
    L.append("")
    L.append("- The frame is UTM zone 17N with no datum shift (pyproj treats WGS84, NAD83 and NAD83(2011) alike here). "
             "The NAD83(2011) LiDAR sits about 0.25 m east and 0.75 m south of the OSM footprints (measured on 390 "
             "isolated OSM buildings); OSM outlines are moved by that much only while sampling heights, and the "
             "shipped outlines are OSM's own.")
    if msl:
        L.append(f"- `MSL_NAVD88` = {msl.get('MSL_NAVD88_m')} m (NOAA station {msl.get('station')}, {msl.get('epoch')}).")
    else:
        L.append("- **`MSL_NAVD88` is not measured yet.** NOAA's tides and currents hosts are blocked from cloud threads. "
                 "Until it is looked up (station 8723214 Virginia Key datums), MI1 uses 0 and lists it here. "
                 "Ground heights in `buildings.json` stay in NAVD88 (`groundNavd88`) so nothing has to be redone.")
    L.append("")
    L.append("## Landmarks")
    L.append("")
    L.append("Appearance is a game choice and never the 2026 status; both are in `assets/miami/landmarks.json`.")
    L.append("")
    L.append("| Landmark | Game name | 2026 status (fact) | Appearance (choice) | Located by |")
    L.append("| --- | --- | --- | --- | --- |")
    for lm in landmarks:
        gn = lm.get("gameName") or (f"pending ({lm.get('gameNamePending')})" if lm.get("gameNamePending") else "")
        L.append(f"| {md(lm['realName'])} | {md(gn)} | {md(lm.get('status2026') or 'not in packet')} | "
                 f"{md(lm.get('appearance') or 'unset: built as standing (see below)')} | {md(lm.get('locatedBy') or '**unresolved**')} |")
    L.append("")
    L.append("- South Beach hotel rows carry no 2026 status in the packet. They stood in the 2021 LiDAR and are built as "
             "existing buildings; their status stays blank until checked (Delano reopened in 2026; the Raleigh is "
             "still under renovation per the packet's notes).")
    L.append("- Mandarin Oriental (Brickell Key): demolished April 2026; **our choice is a cleared, fenced lot**.")
    L.append("- North Squared is omitted (proposed only). The five `undecided` rows did not stand in 2021, so they are omitted.")
    L.append("- Branded towers have no parody name yet: chosen in their landmark phase (MI8, MI9, MI10).")
    if unresolved:
        L.append(f"- **Not located on a footprint ({len(unresolved)}):** {', '.join(unresolved)}. Those with a CVU "
                 "point keep it as their position (placed from a point, not a footprint); the rest have none.")
    L.append("- Mandarin Oriental's address (500 Brickell Key Drive) is not in the packet: it is general knowledge, "
             "unverified here.")
    L.append("- Shipped positions are the matched OSM footprint's centre. Brickell City Centre's shaft points are "
             "the packet's NOAA LiDAR roof-sample windows (their placement used county polygons for guidance).")
    for key, bid, note in shared:
        L.append(f"- `{key}` → `{bid}`: {note}.")
    if part_missing:
        L.append(f"- Building parts with no height (no LiDAR roof, no OSM tag): {', '.join(part_missing)}.")
    L.append("")
    L.append("## Buildings changed after the 2021 LiDAR")
    L.append("")
    L.append("| Building | Name | Note |")
    L.append("| --- | --- | --- |")
    for bid, name, note in changed:
        L.append(f"| {bid} | {md(name)} | {md(note)} |")
    L.append("")
    L.append("## LiDAR kept against a taller OSM tag")
    L.append("")
    L.append("OSM's height disagrees with the 2021 LiDAR and its level count doesn't support it, so the LiDAR stands. "
             "Check these against photos in MI3; some may be towers finished after 2021.")
    L.append("")
    L.append("| Building | Name | Note |")
    L.append("| --- | --- | --- |")
    for bid, name, note in conflicts:
        L.append(f"| {bid} | {md(name)} | {md(note)} |")
    L.append("")
    L.append("## LiDAR flags")
    L.append("")
    L.append("Measured, but worth a look: `multi-level` means the roof spread is large (stepped roofs, churches); "
             "`tower-in-podium` means OSM draws a tower and its podium as one polygon with no building part, so the "
             "main roof (P90, `roofM`) is the podium and `roofTopM` is the tower: **MI3 must not build these as one "
             "slab at either height**; the tower's own outline has to come from a building part, the LiDAR roof "
             "plan or the landmark record.")
    L.append("")
    L.append("| Building | Name | Flags | Roof (m) | Top (m) |")
    L.append("| --- | --- | --- | ---: | ---: |")
    for bid, name, fl, roof, top in flags:
        L.append(f"| {bid} | {md(name)} | {fl} | {roof} | {'' if top is None else round(top, 2)} |")
    L.append("")
    L.extend(handfix.register_lines())
    L.append("## Estimated heights")
    L.append("")
    L.append("Every building whose height is not measured or published.")
    L.append("")
    L.append("| Building | District | Name | Roof (m) | Source | Why |")
    L.append("| --- | --- | --- | ---: | --- | --- |")
    for bid, dist, name, roof, src, note in est:
        L.append(f"| {bid} | {dist} | {md(name)} | {roof} | {src} | {md(note)} |")
    L.append("")
    L.append("## Phase notes")
    L.append("")
    path = DOCS / "approximations.md"
    keep = ""
    if path.exists():
        old = path.read_text()
        if "## Phase notes" in old:
            keep = old.split("## Phase notes", 1)[1].lstrip("\n")
    if not keep:
        keep = ("- MI0: streets have no lane counts in Overture 2026-11-18, so almost every width is a class default "
                "(see `assets/miami/streets.json` meta). MI3 should re-derive lanes from OSM when a lane source is reachable.\n")
    DOCS.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(L) + "\n" + keep)


if __name__ == "__main__":
    sys.exit(main())
