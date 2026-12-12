"""Miami's shops, bars and restaurants from Overture Maps places (#1342; docs/MIAMI-ISLAND.md section 8).

    python3 tools/miami/py/places.py            # fetch (cached) and build
    python3 tools/miami/py/places.py --check    # rebuild in memory and fail if the committed files differ

Reads Overture Maps places, release 2026-11-18.0 (overture_fetch.py, cut to the Miami sea), and writes:
  assets/miami/places.json                   one record per business in Miami: its footprint, storefront type, a
                                             generated parody name and its floor; packet-local metres. No real name,
                                             brand, address, phone, website or Overture id is written.
  tools/miami/py/places-name-hashes.json     truncated SHA-256 of every identifying real name and brand in the
                                             extract (parody.normalise), for the no-real-name test (places.test.ts).

Rules (the ticket's acceptance criteria):
  - licence: a place is used only when every one of its sources is CDLA-Permissive-2.0 or CC0-1.0; others are dropped
    and counted. Closed places (operating_status permanently/temporarily closed) are dropped and counted.
  - not storefronts: beaches, parks, ATMs, parking, civic and public places, homes (places_map.NOT_STOREFRONT) are
    counted by reason and left out.
  - footprint: the footprint containing the place; else the nearest one within MATCH_M whose outline faces a street;
    else none. At most MAX_PER_FOOTPRINT places a footprint (the most confident kept, the rest counted).
  - floor: 'unknown' with no footprint or a footprint with no street frontage (nothing is drawn on a building nobody can
    walk up to); else 'upper' for hotels and offices in towers (roof >= TOWER_M); else 'ground'.
  - district: the district of the place's tile (grid.py's tile districts), 'outer' off them.
  - names: landmarks.DECO_NAMES for curated venues and the landmark hotels, else parody.generated, never the real name.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely.geometry import LineString, Polygon
from shapely.strtree import STRtree

import frame
import overture_fetch as of
import parody
from places_map import STOREFRONTS, storefront_of

RELEASE = of.RELEASE
EXTRACTED = "2026-12-12"           # the day the cached extract was read; bump when re-fetching
OUT = frame.OUT / "places.json"
HASHES = frame.TOOL / "py" / "places-name-hashes.json"
LICENCES = {"CDLA-Permissive-2.0", "CC0-1.0"}
CLOSED = {"permanently_closed", "temporarily_closed"}
MATCH_M = 10.0                     # nearest footprint with street frontage within this, when none contains the place
# Overture puts many places on their street address point: on the pavement or the kerb, a median 13-18 m from the
# building (measured 2026-12-12). A place still unmatched takes the nearest footprint with street frontage within this
# (docs/miami/approximations.md).
ADDRESS_M = 20.0
MAX_PER_FOOTPRINT = 12
TOWER_M = 30.0                     # about nine floors: a hotel or office in here is upstairs, not a shopfront
# Street frontage: the footprint's outline comes within (half the carriageway + FRONTAGE_M) of a street centreline of
# one of these classes (footways and service alleys run past every building, so they don't count).
FRONTAGE_CLASSES = {"primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "pedestrian",
                    "trunk"}
FRONTAGE_M = 20.0
UPPER_TYPES = {"hotel-lobby", "office"}


def to_local(x: float, z: float) -> tuple[float, float]:
    """A placed point (load_placed) back in packet-local metres: the arithmetic places.json was built with before the
    data went packet-local (#1644), so the committed file and the table built from it stay byte for byte."""
    return frame.world_to_local(x, z)


TILE_M = 256.0
CELLS_PER_TILE = 4
ORIGIN_TILE = (math.floor(frame.MIAMI_ORIGIN[0] / TILE_M), math.floor(frame.MIAMI_ORIGIN[1] / TILE_M))


def packet_tile(b, x: float, z: float) -> list[int]:
    """The packet-local tile a place is filed under (world tile minus the tile holding MIAMI_ORIGIN, as every Miami
    table, ARCHITECTURE.md section 2): its footprint's owner tile (grid.py's `cell`), so a building's places are never
    split between tiles; for a place with no footprint, the tile its point is in."""
    if b is not None:
        cx, cz = b["cell"]
        return [cx // CELLS_PER_TILE - ORIGIN_TILE[0], cz // CELLS_PER_TILE - ORIGIN_TILE[1]]
    wx, wz = frame.local_to_world(x, z)
    return [math.floor(wx / TILE_M) - ORIGIN_TILE[0], math.floor(wz / TILE_M) - ORIGIN_TILE[1]]


def load_tile_districts() -> dict[tuple[int, int], str]:
    """Packet-local tile -> district id, from grid.py's tile districts (assets/miami/tiles/index.json, world tiles)."""
    index = json.loads((frame.OUT / "tiles" / "index.json").read_text())
    return {(tx - ORIGIN_TILE[0], tz - ORIGIN_TILE[1]): d["id"] for d in index["districts"] for tx, tz in d["tiles"]}


def place_id(overture_id: str) -> str:
    return "pl-" + hashlib.sha256(overture_id.encode()).hexdigest()[:10]


def load_buildings():
    data = frame.load_placed(frame.OUT / "buildings.json")      # `cell` placed too: packet_tile reads world cells
    # #1337's LiDAR traces are low-confidence shapes (often a podium or sliver beside an OSM tower): businesses stay on
    # the OSM footprints until the island build tickets place the traces.
    items = [b for b in data["items"] if b.get("footprintSource") != "lidar-trace"]
    polys = []
    for b in items:
        ring = [to_local(x, z) for x, z in b["outline"]]
        holes = [[to_local(x, z) for x, z in h] for h in b.get("holes") or []]
        p = Polygon(ring, holes)
        polys.append(p if p.is_valid else p.buffer(0))
    return data["meta"], items, polys


def load_frontage(items, polys):
    """Whether each footprint faces a street (FRONTAGE_CLASSES within half width + FRONTAGE_M)."""
    streets = frame.load_placed(frame.OUT / "streets.json")["items"]
    zones = []
    for s in streets:
        if s.get("class") not in FRONTAGE_CLASSES or len(s["points"]) < 2:
            continue
        line = LineString([to_local(x, z) for x, z in s["points"]])
        zones.append(line.buffer((s.get("widthM") or 8.0) / 2 + FRONTAGE_M, cap_style="flat"))
    tree = STRtree(zones)
    hits = tree.query(polys, predicate="intersects")
    faces = np.zeros(len(polys), dtype=bool)
    faces[np.unique(hits[0])] = True
    return faces


def read_places():
    of.fetch("places", "place", frame.sea_bbox_lonlat())
    t = of.load("places", "place")
    cols = ["id", "geometry", "confidence", "names", "brand", "sources", "operating_status", "basic_category", "taxonomy"]
    return t.select(cols).to_pylist()


def build():
    meta_b, items, polys = load_buildings()
    faces = load_frontage(items, polys)
    tree = STRtree(polys)
    rows = read_places()
    x0, z0, x1, z1 = frame.SEA_LOCAL

    # Every identifying real name and brand in the extract: the generator steers clear of them and the test checks.
    categories = set()
    for r in rows:
        tax = r["taxonomy"] or {}
        for c in [r["basic_category"], tax.get("primary"), *(tax.get("hierarchy") or [])]:
            if c:
                categories.add(parody.normalise(c.replace("_", " ")))
    banned: set[str] = set()
    for r in rows:
        for real in ((r["names"] or {}).get("primary"), ((r["brand"] or {}).get("names") or {}).get("primary")):
            if real and parody.identifying(real, categories):
                banned.update(parody.name_hash(v) for v in parody.real_variants(real, categories))

    counts = Counter()
    dropped = Counter()
    not_store = Counter()
    defaulted = Counter()
    by_root = Counter()
    kept = []
    for r in rows:
        counts["read"] += 1
        pt = shapely.from_wkb(r["geometry"])
        lx, lz = frame.lonlat_to_local(pt.x, pt.y)
        if not (x0 <= lx <= x1 and z0 <= lz <= z1):
            counts["outsideSea"] += 1
            continue
        licences = {s["license"] for s in r["sources"] or []}
        if not licences or not licences <= LICENCES:
            dropped["licence"] += 1
            continue
        if r["operating_status"] in CLOSED:
            dropped["closed"] += 1
            continue
        tax = r["taxonomy"] or {}
        hier = tax.get("hierarchy") or []
        store, reason, route = storefront_of(r["basic_category"], tax.get("primary"), hier[0] if hier else None)
        if reason:
            not_store[reason] += 1
            continue
        if route == "default":
            defaulted[r["basic_category"] or "(none)"] += 1
        elif route == "root" and store == "service":
            by_root[r["basic_category"]] += 1
        kept.append({
            "overture": r["id"], "x": float(lx), "z": float(lz), "storefront": store,
            "category": tax.get("primary") or r["basic_category"] or "unknown",
            "confidence": round(float(r["confidence"] or 0.0), 3),
            "real": (r["names"] or {}).get("primary"),
        })

    # Footprint match: containing footprint, else the nearest with street frontage within MATCH_M, else ADDRESS_M.
    pts = shapely.points([(p["x"], p["z"]) for p in kept])
    inside = tree.query(pts, predicate="within")
    owner = np.full(len(kept), -1)
    for pi, bi in zip(*inside):
        if owner[pi] < 0 or polys[bi].area < polys[owner[pi]].area:   # nested parts: the smallest container
            owner[pi] = bi
    near_i, near_b = tree.query(pts, predicate="dwithin", distance=ADDRESS_M)
    best = {}
    for pi, bi in zip(near_i, near_b):
        if owner[pi] >= 0 or not faces[bi]:
            continue
        d = polys[bi].distance(pts[pi])
        if pi not in best or d < best[pi][0] or (d == best[pi][0] and items[bi]["id"] < items[best[pi][1]]["id"]):
            best[pi] = (d, bi)
    for pi, (d, bi) in best.items():
        owner[pi] = bi
        kept[pi]["near"] = "near" if d <= MATCH_M else "address"

    # Landmark names: only the hotel itself takes a landmark hotel's name; other tenants of the building (and of a
    # nightlife landmark's building) get their own, unless their real name is a curated venue.
    lm = json.loads((frame.OUT / "landmarks.json").read_text())["items"]
    lm_name = {l["buildingId"]: l for l in lm if l.get("buildingId") and l.get("gameName")}
    lm_kind = {"hotel": {"hotel-lobby"}}
    # A nightlife venue's name goes only on its own footprint (nightlife.json, #1334): Overture puts some venues' points
    # on the building next door (Rose Bar at Delano falls in the Gale's), and a closed venue's old place keeps a
    # generated name.
    nl_path = frame.OUT / "nightlife.json"
    nl_home = ({e["gameName"]: e["buildingId"] for e in json.loads(nl_path.read_text())["items"]}
               if nl_path.exists() else {})

    def fixed_name(i: int) -> str | None:
        """A decided name: a curated venue's, or a landmark hotel's for the hotel itself."""
        p, bi = kept[i], int(owner[i])
        name = parody.curated(p["real"])
        if name in nl_home and (bi < 0 or items[bi]["id"] != nl_home[name]):
            name = None
        if not name and bi >= 0 and items[bi]["id"] in lm_name:
            l = lm_name[items[bi]["id"]]
            if p["storefront"] in lm_kind.get(l["kind"], set()):
                name = l["gameName"]
        if name and any(parody.name_hash(q) in banned for q in parody.probes(name)):
            # A decided landmark name can still hold a word some real business is called (Deco Welcome Center:
            # "Deco"): the storefront takes a generated name instead, so the no-real-name rule holds (#1333).
            return None
        return name

    # Overture often lists one venue twice (two sources), sometimes on two parts of one building: a decided name keeps
    # its most confident record within ADDRESS_M (before the cap, so a duplicate never takes a real tenant's slot).
    fixed = {i: n for i in range(len(kept)) if (n := fixed_name(i))}
    dupes = set()
    for i, n in fixed.items():
        for j, m in fixed.items():
            if j != i and m == n and math.hypot(kept[i]["x"] - kept[j]["x"], kept[i]["z"] - kept[j]["z"]) <= ADDRESS_M:
                if (kept[j]["confidence"], place_id(kept[i]["overture"])) > (kept[i]["confidence"], place_id(kept[j]["overture"])):
                    dupes.add(i)
                    break
    dropped["duplicate"] = len(dupes)

    # Cap per footprint: the most confident MAX_PER_FOOTPRINT stay.
    by_fp = defaultdict(list)
    for i, p in enumerate(kept):
        if owner[i] >= 0 and i not in dupes:
            by_fp[int(owner[i])].append(i)
    over = set()
    for bi, idx in by_fp.items():
        if len(idx) > MAX_PER_FOOTPRINT:
            idx.sort(key=lambda i: (-kept[i]["confidence"], place_id(kept[i]["overture"])))
            over.update(idx[MAX_PER_FOOTPRINT:])
    dropped["overflow"] = len(over)

    tile_district = load_tile_districts()
    out = []
    used: dict[tuple[int, int], set[str]] = defaultdict(set)
    per_district = defaultdict(Counter)
    for i in sorted(range(len(kept)), key=lambda i: place_id(kept[i]["overture"])):
        p = kept[i]
        bi = int(owner[i])
        b = items[bi] if bi >= 0 else None
        tile = packet_tile(b, p["x"], p["z"])
        district = tile_district.get(tuple(tile), "outer")
        if i in dupes:
            continue
        c = per_district[district]
        c["places"] += 1
        c["matched" if b else "unmatched"] += 1
        c[p.get("near") or ("inside" if b else "none")] += 1
        if i in over:
            c["overflow"] += 1
            continue
        pid = place_id(p["overture"])
        name = fixed[i] if i in fixed else parody.generated(pid, p["storefront"], banned, used[tuple(tile)])
        if b is None or not faces[bi]:
            floor = "unknown"       # no footprint, or one nobody can walk up to from a street
        elif p["storefront"] in UPPER_TYPES and max(b["roofM"], b.get("roofTopM") or 0) >= TOWER_M:
            floor = "upper"
        else:
            floor = "ground"
        out.append({
            "id": pid, "buildingId": b["id"] if b else None, "x": round(p["x"], 2), "z": round(p["z"], 2),
            "storefront": p["storefront"], "category": p["category"], "gameName": name,
            "confidence": p["confidence"], "floor": floor, "tile": tile,
        })
        c["shipped"] += 1
        c["shippedMatched"] += 1 if b else 0
    if len({o["id"] for o in out}) != len(out):
        raise SystemExit("places: two Overture ids hash to one place id")
    out.sort(key=lambda o: (o["buildingId"] or "~", -o["confidence"], o["id"]))

    matched = sum(1 for o in out if o["buildingId"])
    fr = frame.packet_frame()
    meta = {
        "source": "Overture Maps Foundation places",
        "release": RELEASE,
        "licence": "CDLA-Permissive-2.0",
        "licenceUrl": "https://cdla.dev/permissive-2-0/",
        "extracted": EXTRACTED,
        "generator": "tools/miami/py/places.py",
        "names": "generated parodies (tools/miami/py/parody.py); no real business or brand name is stored",
        # Packet-local, so a move of the frame touches nothing here (ARCHITECTURE.md section 3): no world origin.
        "frame": frame.FRAME,
        "packetFrame": {"origin": fr["origin"], "originLonLat": fr["originLonLat"], "originUtm17n": fr["originUtm17n"],
                  "coordinates": "packet-local metres: x = UTM_E - originE (east), z = originN - UTM_N (south)",
                  "tiles": "packet-local 256 m tiles: world tile minus the tile holding the Miami origin"},
        "storefronts": list(STOREFRONTS),
        "rules": {"matchM": MATCH_M, "addressM": ADDRESS_M, "maxPerFootprint": MAX_PER_FOOTPRINT, "towerM": TOWER_M,
                  "frontageM": FRONTAGE_M, "frontageClasses": sorted(FRONTAGE_CLASSES), "licences": sorted(LICENCES)},
        "counts": {
            "read": counts["read"], "outsideSea": counts["outsideSea"],
            "total": len(out), "matched": matched, "unmatched": len(out) - matched,
            "matchedBy": dict(sorted(Counter(o["by"] for o in [{"by": kept[i].get("near") or ("inside" if owner[i] >= 0 else "none")}
                                                                    for i in range(len(kept)) if i not in over and i not in dupes]).items())),
            "dropped": dict(sorted(dropped.items())), "notStorefront": dict(sorted(not_store.items())),
            "defaultedToService": dict(sorted(defaulted.items())),
            "serviceByRoot": dict(sorted(by_root.items())),
            "perStorefront": dict(sorted(Counter(o["storefront"] for o in out).items())),
            "perFloor": dict(sorted(Counter(o["floor"] for o in out).items())),
            "perDistrict": {d: dict(sorted(c.items())) for d, c in sorted(per_district.items())},
        },
    }
    hashes = {"meta": {"what": "SHA-256 (first 16 hex) of every identifying real place and brand name in the Overture "
                               "extract, normalised by parody.normalise; tools/miami/src/places.test.ts checks shipped "
                               "names against it", "release": RELEASE, "hexChars": parody.HASH_HEX,
                       "count": len(banned)},
              "hashes": sorted(banned)}
    return {"meta": meta, "places": out}, hashes


def dump(obj) -> str:
    # One place a line: diffs stay readable and the file stays small.
    if "places" in obj:
        head = json.dumps(obj["meta"], ensure_ascii=False, indent=1)
        body = ",\n".join(json.dumps(p, ensure_ascii=False, separators=(",", ":")) for p in obj["places"])
        return f'{{"meta": {head},\n"places": [\n{body}\n]}}\n'
    head = json.dumps(obj["meta"], indent=1)
    return f'{{"meta": {head},\n"hashes": {json.dumps(obj["hashes"], separators=(",", ":"))}}}\n'


def main():
    check = "--check" in sys.argv
    places, hashes = build()
    files = {OUT: dump(places), HASHES: dump(hashes)}
    if check:
        stale = [str(p) for p, text in files.items() if not p.exists() or p.read_text() != text]
        if stale:
            raise SystemExit(f"places --check: stale {stale}")
        print("places --check: up to date")
        return
    for p, text in files.items():
        p.write_text(text)
    c = places["meta"]["counts"]
    print(json.dumps(c, indent=1))
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB) and {HASHES} ({HASHES.stat().st_size // 1024} KB), "
          f"{dt.date.today()}", file=sys.stderr)


if __name__ == "__main__":
    main()
