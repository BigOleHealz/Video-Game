"""Miami's street furniture table (#1340; docs/MIAMI-ISLAND.md section 8, roadmap W0 data lane).

    python3 tools/miami/py/furniture.py            # build assets/miami/street-furniture.json
    python3 tools/miami/py/furniture.py --check    # rebuild in memory and fail if the committed file differs

Reads Codex handoff-2 `ground/street-furniture.csv` (the newest copy in lane b, codex_sources.resolve) and
`assets/miami/streets.json`, `landuse.json`, `shoreline.json`, and writes `assets/miami/street-furniture.json`:

  points          the 114 mapped bus stops and shelters and the 22 mapped street lamps (OpenStreetMap nodes), at their
                  CSV position unchanged (packet-local metres), each tied to the nearest street within POINT_STREET_M
                  (a street of the CSV's street name first, then any carriageway, or for a lamp any street or path)
                  and the side of it they stand on.
  sections        the 15 estimated streetscape typologies (Ocean Drive west and east, Collins, Washington, ...), each
                  matched to streets.json ids by the rules in SECTIONS (street names, cross-street limits, an area), with
                  the published Ocean Drive design controls applied where they apply.
  designControls  the four published Ocean Drive cross-section and lighting records.
  classDefaults   a recipe for every streets.json class, all estimates, for every street no section covers.

The game reads it through shared/world/miami/furniture.ts (`furnitureFor`). Only OSM positions (ODbL) and published
dimensions ship; photo references are research text for the build tickets, never images. Every estimate is listed in
docs/miami/approximations.md ("Street furniture").
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from collections import Counter

import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points
from shapely.strtree import STRtree

import codex_sources as cs
import frame

OUT = frame.OUT / "street-furniture.json"
CSV_LOGICAL = "ground/street-furniture.csv"
CHECKED = "2026-12-10"                    # the CSV's checked_date (Codex handoff-2)
POINT_STREET_M = 15.0                     # a point's street: the nearest within this, else none (ticket AC1)
AREA_NEAR_M = 200.0                       # an `area` park's parts within this of its `areaNear` street
ISLAND_EDGE_M = 35.0                      # a path this close to an island's shore is its edge walk
JUNCTION_M = 40.0                         # a cross street must pass this close to the main street to bound a section
# Streets a bus stop or lamp can serve when the CSV's street name finds none nearby: carriageways, not paths.
CARRIAGEWAYS = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified",
                "living_street", "service", "pedestrian", "unknown"}
PATHS = {"footway", "cycleway", "path", "pedestrian", "steps"}

# The 15 typologies matched to streets.json ids. `names`: the OSM street names; `along`: two cross streets (each a
# list of names, the junction nearest the main street wins) bounding the stretch; `area`: a landuse park whose
# outline holds the item's midpoint; `near`: a street name the item must come within `nearM` of; `classes`: limit
# the classes. `side`: the compass side of the street the typology describes (null = both). Limits are read from
# each row's `segment` text; where the text is vague the choice is recorded here and in approximations.md.
SECTIONS: dict[str, dict] = {
    "streetscape-01": {"names": ["Ocean Drive"], "along": [["5th Street"], ["14th Place"]], "side": "west"},
    "streetscape-02": {"names": ["Ocean Drive"], "along": [["5th Street"], ["15th Street"]], "side": "east"},
    "streetscape-03": {"names": ["Collins Avenue"], "along": [["5th Street"], ["17th Street"]]},
    "streetscape-04": {"names": ["Washington Avenue"], "along": [["5th Street"], ["17th Street"]]},
    "streetscape-05": {"names": ["Española Way", "Espanola Way"], "along": [["Washington Avenue"], ["Drexel Avenue"]]},
    "streetscape-06": {"names": ["Lincoln Road"], "along": [["Washington Avenue"], ["Alton Road"]]},
    # The Beachwalk is the paved path through Lummus Park: every path in the park (5th to 15th Street). OSM has a
    # Downtown park of the same name too: only the park parts within AREA_NEAR_M of Ocean Drive count.
    "streetscape-07": {"classes": PATHS, "area": "Lummus Park", "areaNear": "Ocean Drive"},
    "streetscape-08": {"names": ["West Avenue"], "along": [["5th Street"], ["17th Street"]]},
    # "River to SE 15th Street": Brickell's cross street there is Southeast 15th Road. The bridge is not included.
    "streetscape-09": {"names": ["Brickell Avenue"], "along": [["Brickell Avenue Bridge"], ["Southeast 15th Road"]]},
    # "Brickell City Centre and nearby blocks": SE/SW 6th to SE/SW 10th Street (the centre is 6th to 8th).
    "streetscape-10": {"names": ["South Miami Avenue"],
                       "along": [["Southeast 6th Street", "Southwest 6th Street"], ["Southeast 10th Street", "Southwest 10th Street"]]},
    "streetscape-11": {"names": ["Brickell Bay Drive"]},
    # Brickell Key's island-edge walk: the paths on the island (the CUSP land holding Brickell Key Boulevard, which
    # lies wholly on it) within ISLAND_EDGE_M of its shore. (OSM's `Baywalk` paths are on the mainland's bay shore.)
    "streetscape-12": {"classes": PATHS, "island": "Brickell Key Boulevard"},
    # "Bayfront Park and museum frontage": Bayfront Park's south end (SE 2nd Street) to Museum Park's north (NE 13th).
    "streetscape-13": {"names": ["Biscayne Boulevard"], "along": [["Southeast 2nd Street"], ["Northeast 13th Street"]]},
    "streetscape-14": {"names": ["Riverwalk", "Riverwalk ."], "near": "Brickell Avenue Bridge", "nearM": 450.0},
    "streetscape-15": {"names": ["Northeast 11th Street"], "along": [["North Miami Avenue"], ["Biscayne Boulevard"]]},
}

# Ocean Drive's published 2021 sections and 2025 lighting record (City of Miami Beach): which quantity each holds and
# the typology it governs. They win over the typology's estimated range there (ticket AC6).
CONTROLS = {
    "ocean-drive-2021-ped-clear": ("pedestrian-clear", "streetscape-01"),
    "ocean-drive-2021-cafe": ("cafe-band", "streetscape-01"),
    "ocean-drive-2021-east": ("east-sidewalk", "streetscape-02"),
    "ocean-drive-2025-lighting": ("lighting", None),
}

# Per-class recipes for every street no section covers: all estimates (US/FDOT-typical roadway lighting and Miami
# street practice, not a survey), in metres. lampHeightM is an estimate too: no lamp height in Miami was surveyed.
# shelterEveryM: a stop on a stretch with no mapped stop within that distance (null: none added).
LAMP_ROAD = "Cobra-head roadway luminaires on mast arms or concrete poles"
CLASS_DEFAULTS: dict[str, dict] = {
    "motorway": {"lampType": "High-mast or cobra-head roadway luminaires", "lampSpacingM": [60, 90], "lampHeightM": [12, 15],
                 "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
    "trunk": {"lampType": LAMP_ROAD, "lampSpacingM": [40, 60], "lampHeightM": [10, 12],
              "palmSpacingM": [10, 20], "sidewalkWidthM": [1.5, 2.5], "shelterEveryM": 400},
    "primary": {"lampType": LAMP_ROAD, "lampSpacingM": [35, 50], "lampHeightM": [9, 12],
                "palmSpacingM": [9, 18], "sidewalkWidthM": [2.0, 3.5], "shelterEveryM": 400},
    "secondary": {"lampType": LAMP_ROAD, "lampSpacingM": [35, 50], "lampHeightM": [9, 11],
                  "palmSpacingM": [10, 20], "sidewalkWidthM": [1.8, 3.0], "shelterEveryM": 400},
    "tertiary": {"lampType": LAMP_ROAD, "lampSpacingM": [35, 55], "lampHeightM": [8, 10],
                 "palmSpacingM": [10, 20], "sidewalkWidthM": [1.5, 2.5], "shelterEveryM": None},
    "residential": {"lampType": "Cobra-head luminaires on utility poles", "lampSpacingM": [45, 70], "lampHeightM": [7.5, 9],
                    "palmSpacingM": [12, 25], "sidewalkWidthM": [1.2, 1.8], "shelterEveryM": None},
    "unclassified": {"lampType": "Cobra-head luminaires on utility poles", "lampSpacingM": [45, 70], "lampHeightM": [7.5, 9],
                     "palmSpacingM": [12, 25], "sidewalkWidthM": [1.2, 1.8], "shelterEveryM": None},
    "unknown": {"lampType": "Cobra-head luminaires on utility poles", "lampSpacingM": [45, 70], "lampHeightM": [7.5, 9],
                "palmSpacingM": [12, 25], "sidewalkWidthM": [1.2, 1.8], "shelterEveryM": None},
    "living_street": {"lampType": "Pedestrian-scale post-top lanterns", "lampSpacingM": [20, 30], "lampHeightM": [4, 5],
                      "palmSpacingM": [8, 15], "sidewalkWidthM": None, "shelterEveryM": None},
    "pedestrian": {"lampType": "Pedestrian-scale post-top lanterns", "lampSpacingM": [15, 25], "lampHeightM": [4, 5],
                   "palmSpacingM": [8, 15], "sidewalkWidthM": None, "shelterEveryM": None},
    "service": {"lampType": "Building wall packs only", "lampSpacingM": None, "lampHeightM": None,
                "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
    "footway": {"lampType": "Low pedestrian bollards or post-tops where lit (parks, plazas)", "lampSpacingM": [20, 35],
                "lampHeightM": [3.5, 4.5], "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
    "cycleway": {"lampType": "Low pedestrian bollards or post-tops where lit (parks, plazas)", "lampSpacingM": [20, 35],
                 "lampHeightM": [3.5, 4.5], "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
    "path": {"lampType": "Low pedestrian bollards or post-tops where lit (parks, plazas)", "lampSpacingM": [20, 35],
             "lampHeightM": [3.5, 4.5], "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
    "steps": {"lampType": "Building or wall lights only", "lampSpacingM": None, "lampHeightM": None,
              "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
    "track": {"lampType": "Unlit", "lampSpacingM": None, "lampHeightM": None,
              "palmSpacingM": None, "sidewalkWidthM": None, "shelterEveryM": None},
}

SOURCES = [
    {"id": "osm", "title": "OpenStreetMap nodes (bus stops, shelters, street lamps), read by Codex handoff 2",
     "url": "https://www.openstreetmap.org/copyright", "licence": "ODbL-1.0, © OpenStreetMap contributors",
     "vintage": f"native OSM, checked {CHECKED}"},
    {"id": "overture-streets", "title": "Street ids from assets/miami/streets.json (Overture Maps 2026-11-18.0, OSM only)",
     "url": "https://overturemaps.org", "licence": "ODbL-1.0, © OpenStreetMap contributors", "vintage": "2026-11-18.0"},
    {"id": "miami-beach-ocean-drive-2021", "title": "City of Miami Beach, Ocean Drive options, 17 June 2021 (cross sections; dimensions only)",
     "url": "https://docmgmt.miamibeachfl.gov/WebLink/edoc/272830/Ocean%20Drive%20Options%206-17-2021%20%28003%29.pdf?dbid=0&repo=CityClerk#page=9",
     "licence": "public record, dimensions cited only", "vintage": "2021"},
    {"id": "miami-beach-ocean-drive-2025", "title": "City of Miami Beach, LTC 141-2025, Ocean Drive corridor sidewalks and lighting (reference only)",
     "url": "https://docmgmt.miamibeachfl.gov/WebLink/edoc/301539/LTC%20141-2025%20Update%20on%20implementation%20of%20sidewalks%20and%20lighting%20improvements%20on%20the%20G.O.%20Bond%20Ocean%20Drive%20Corridor%20Improvements%20Project.pdf?dbid=0&repo=CityClerk#page=58",
     "licence": "public record, cited only", "vintage": "2025"},
    {"id": "codex-handoff-2", "title": "Streetscape typologies (estimates) from the Codex research packet, handoff 2",
     "url": "docs/miami-recreation/handoff-2/ground/street-furniture.csv (branch codex/miami-specs-2 and later)",
     "licence": "project research (estimates)", "vintage": CHECKED},
]


def num(v: str) -> float | None:
    return float(v) if v.strip() else None


def rng(lo: str, hi: str) -> list[float] | None:
    a, b = num(lo), num(hi)
    if a is None and b is None:
        return None
    if a is None or b is None:
        raise SystemExit(f"half a range: {lo!r} {hi!r}")
    return [a, b]


def local_line(item) -> LineString:
    ox, oz = frame.MIAMI_ORIGIN
    return LineString([(x - ox, z - oz) for x, z in item["points"]])


def side_of(line: LineString, p: Point) -> str:
    """'left' or 'right' of the street's digitised direction (x east, z south: a positive cross is the right)."""
    d = line.project(p)
    a = line.interpolate(max(0.0, d - 1.0))
    b = line.interpolate(min(line.length, d + 1.0))
    dx, dz = b.x - a.x, b.y - a.y
    vx, vz = p.x - a.x, p.y - a.y
    return "right" if dx * vz - dz * vx > 0 else "left"


def axis_of(lines: list[LineString]) -> tuple[float, float]:
    """Unit direction of a street's run (principal axis of its vertices)."""
    pts = [c for ln in lines for c in ln.coords]
    mx = sum(p[0] for p in pts) / len(pts)
    mz = sum(p[1] for p in pts) / len(pts)
    sxx = sum((p[0] - mx) ** 2 for p in pts)
    szz = sum((p[1] - mz) ** 2 for p in pts)
    sxz = sum((p[0] - mx) * (p[1] - mz) for p in pts)
    ang = 0.5 * math.atan2(2 * sxz, sxx - szz)
    return math.cos(ang), math.sin(ang)


def build() -> dict:
    src = cs.resolve("b")[CSV_LOGICAL]
    raw = src.read_bytes()
    rows = cs.read_csv(src)
    clean, county = cs.reject_county(rows)
    if county:
        raise SystemExit(f"county rows in the street furniture CSV: {[r['record_id'] for r in county]}")
    streets = json.loads((frame.OUT / "streets.json").read_text())
    landuse = json.loads((frame.OUT / "landuse.json").read_text())
    if streets["meta"]["frame"]["miamiOrigin"] != list(frame.MIAMI_ORIGIN):
        raise SystemExit("streets.json is in another frame: run reframe.py first")
    items = streets["items"]
    lines = [local_line(i) for i in items]
    tree = STRtree(lines)
    by_name: dict[str, list[int]] = {}
    for k, it in enumerate(items):
        if it.get("name"):
            by_name.setdefault(it["name"], []).append(k)

    # Points: mapped bus stops, shelters and lamps.
    points = []
    for r in clean:
        if r["kind"] not in ("bus_stop", "street_lamp"):
            continue
        kind = "street-lamp" if r["kind"] == "street_lamp" else ("bus-shelter" if r["furniture_type"] == "mapped shelter" else "bus-stop")
        x, z = float(r["x_m"]), float(r["z_m"])
        p = Point(x, z)
        best = None
        for k in by_name.get(r["street"], []):
            d = lines[k].distance(p)
            if d <= POINT_STREET_M and (best is None or d < best[0]):
                best = (d, k)
        if best is None:
            for k in tree.query(p.buffer(POINT_STREET_M)):
                k = int(k)
                if kind != "street-lamp" and items[k]["class"] not in CARRIAGEWAYS:
                    continue                                  # a stop serves a road; a lamp may light a path or plaza
                d = lines[k].distance(p)
                if d <= POINT_STREET_M and (best is None or d < best[0]):
                    best = (d, k)
        osm = r["record_id"].removeprefix("osm-node-")
        if not osm.isdigit():
            raise SystemExit(f"point {r['record_id']} is not an OSM node")
        points.append({
            "id": r["record_id"], "kind": kind, "district": r["district"], "x": x, "z": z,
            "streetId": items[best[1]]["id"] if best else None,
            "side": side_of(lines[best[1]], p) if best else None,
            "osm": f"n{osm}", "basis": r["value_basis"], "confidence": r["confidence"],
        })

    # Sections: typologies matched to street ids.
    parks: dict[str, list[Polygon]] = {}
    for it in landuse["items"]:
        if it.get("name") and "outline" in it:
            ox, oz = frame.MIAMI_ORIGIN
            parks.setdefault(it["name"], []).append(Polygon([(x - ox, z - oz) for x, z in it["outline"]]).buffer(0))

    shore = json.loads((frame.OUT / "shoreline.json").read_text())
    lands = []
    for it in shore["items"]:
        ox, oz = frame.MIAMI_ORIGIN
        ring = [(x - ox, z - oz) for x, z in it["points"]]
        if len(ring) > 3 and (poly := Polygon(ring)).is_valid:
            lands.append(poly)

    def junction(main: list[int], cross_names: list[str]) -> Point:
        best = None
        main_geom = [lines[k] for k in main]
        for n in cross_names:
            for c in by_name.get(n, []):
                for ml in main_geom:
                    d = ml.distance(lines[c])
                    if d <= JUNCTION_M and (best is None or d < best[0]):
                        best = (d, nearest_points(ml, lines[c])[0])   # the point on the main street nearest it
        if best is None:
            raise SystemExit(f"no junction with {cross_names}")
        return best[1]

    sections, controls_out = [], []
    rows_by_id = {r["record_id"]: r for r in clean}
    for sid, rule in SECTIONS.items():
        r = rows_by_id[sid]
        cand = [k for n in rule.get("names", []) for k in by_name.get(n, [])] if "names" in rule else list(range(len(items)))
        if "classes" in rule:
            cand = [k for k in cand if items[k]["class"] in rule["classes"]]
        if "area" in rule:
            near = [lines[k] for k in by_name[rule["areaNear"]]]
            parts = [a for a in parks[rule["area"]] if min(a.distance(l) for l in near) <= AREA_NEAR_M]
            area = shapely.union_all(parts)
            cand = [k for k in cand if area.contains(lines[k].interpolate(0.5, normalized=True))]
        if "island" in rule:
            anchor = lines[by_name[rule["island"]][0]].interpolate(0.5, normalized=True)
            land = next(l for l in lands if l.contains(anchor))
            cand = [k for k in cand if land.contains(mid := lines[k].interpolate(0.5, normalized=True))
                    and land.exterior.distance(mid) <= ISLAND_EDGE_M]
        if "near" in rule:
            ref = [lines[k] for k in by_name[rule["near"]]]
            cand = [k for k in cand if min(l.distance(lines[k]) for l in ref) <= rule["nearM"]]
        if "along" in rule:
            ax, az = axis_of([lines[k] for k in cand])
            ja, jb = junction(cand, rule["along"][0]), junction(cand, rule["along"][1])
            lo, hi = sorted((ja.x * ax + ja.y * az, jb.x * ax + jb.y * az))
            keep = []
            for k in cand:
                s = [x * ax + z * az for x, z in lines[k].coords]
                if min(max(s), hi) - max(min(s), lo) > 1.0:          # overlaps the stretch by more than a metre
                    keep.append(k)
            cand = keep
        ids = sorted({items[k]["id"] for k in cand})
        if not ids:
            raise SystemExit(f"{sid} matched no street")
        sections.append({
            "id": sid, "district": r["district"], "street": r["street"], "segment": r["segment"],
            "side": rule.get("side"), "streetIds": ids,
            "lampType": r["furniture_type"], "lampSpacingM": None, "lampHeightM": None,
            "palmSpecies": r["palm_species"] or None,
            "palmSpacingM": rng(r["palm_spacing_min_m"], r["palm_spacing_max_m"]),
            "sidewalkWidthM": rng(r["sidewalk_width_min_m"], r["sidewalk_width_max_m"]),
            "sidewalkBasis": r["value_basis"],
            "pedestrianClearM": None, "cafeBandM": None, "controls": [],
            "cafeOrShelterLayout": r["cafe_or_shelter_layout"] or None,
            "basis": r["value_basis"], "confidence": r["confidence"],
            "source": r["source_url"], "photoRef": r["photo_ref"] or None, "checked": r["checked_date"],
        })

    by_section = {s["id"]: s for s in sections}
    for cid, (quantity, target) in CONTROLS.items():
        r = rows_by_id[cid]
        lo, hi = num(r["sidewalk_width_min_m"]), num(r["sidewalk_width_max_m"])
        if lo != hi:
            raise SystemExit(f"{cid}: a design control is one value")
        controls_out.append({"id": cid, "street": r["street"], "quantity": quantity, "valueM": lo,
                             "basis": r["value_basis"], "confidence": r["confidence"], "source": r["source_url"],
                             "note": r["cafe_or_shelter_layout"]})
        if target is None:
            by_section["streetscape-01"]["controls"].append(cid)
            by_section["streetscape-02"]["controls"].append(cid)
            continue
        s = by_section[target]
        s["controls"].append(cid)
        if quantity == "pedestrian-clear":
            s["pedestrianClearM"] = lo
        elif quantity == "cafe-band":
            s["cafeBandM"] = lo
        elif quantity == "east-sidewalk":
            s["sidewalkWidthM"] = [lo, lo]
            s["sidewalkBasis"] = "published"
    # Ocean Drive west: the published clear path plus the café band (curb included) is the sidewalk.
    west = by_section["streetscape-01"]
    total = round(west["pedestrianClearM"] + west["cafeBandM"], 4)
    west["sidewalkWidthM"] = [total, total]
    west["sidewalkBasis"] = "derived"                     # our sum of two published bands

    kinds = Counter(p["kind"] for p in points)
    classes = sorted({i["class"] for i in items})
    missing = [c for c in classes if c not in CLASS_DEFAULTS]
    if missing:
        raise SystemExit(f"no class default for {missing}")
    return {
        "meta": {
            "generator": "tools/miami/py/furniture.py",
            "sources": SOURCES,
            "checked": CHECKED,
            "csv": {"path": src.path, "sha256": hashlib.sha256(raw).hexdigest()[:16], "rows": len(rows)},
            "frame": {"units": "metres", "coords": "packet-local (world = local + MIAMI_ORIGIN); x east, z south"},
            "rules": {"pointStreetM": POINT_STREET_M, "junctionM": JUNCTION_M,
                      "side": "points: left/right of the street's digitised direction; sections: compass side or null for both"},
            "counts": {"points": len(points), **{k: kinds[k] for k in sorted(kinds)},
                       "pointsWithStreet": sum(1 for p in points if p["streetId"]), "sections": len(sections),
                       "sectionStreetIds": sum(len(s["streetIds"]) for s in sections)},
            "note": "Ranges are [min, max] metres; null = not known (never 0). Sections and class defaults are estimates "
                    "(docs/miami/approximations.md, Street furniture); lamp heights and spacings were not surveyed.",
        },
        "points": points,
        "sections": sections,
        "designControls": controls_out,
        "classDefaults": {c: {**CLASS_DEFAULTS[c], "basis": "estimate"} for c in sorted(CLASS_DEFAULTS)},
    }


def dump(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, indent=1) + "\n"


def main() -> None:
    doc = build()
    text = dump(doc)
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            raise SystemExit(f"{OUT.relative_to(frame.ROOT)} is stale: run python3 tools/miami/py/furniture.py")
        print("street-furniture.json is current")
        return
    OUT.write_text(text)
    c = doc["meta"]["counts"]
    print(f"wrote {OUT.relative_to(frame.ROOT)}: {c}")
    for s in doc["sections"]:
        print(f"  {s['id']} {s['street']} ({s['side'] or 'both'}): {len(s['streetIds'])} street ids")


if __name__ == "__main__":
    main()
