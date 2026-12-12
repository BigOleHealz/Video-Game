"""Miami nightlife table: the 34 South Beach and Brickell/Downtown venues (#1334).

    python3 tools/miami/py/nightlife.py              # write assets/miami/nightlife.json, patch landmarks.json /
                                                     # buildings.json, rewrite the approximations block
    python3 tools/miami/py/nightlife.py --check      # rebuild in memory and fail if the committed files differ
    python3 tools/miami/py/nightlife.py --plot DIR   # also draw the two data plots (needs matplotlib)

Inputs (all in the repo; game code never reads them):
  docs/miami-recreation/data/nightlife-southbeach.csv                      the pinned packet's 10 venues (7bc65fb)
  docs/miami-recreation/handoff-2/nightlife/nightlife-southbeach-additions.csv  15 rows: 7 supplements + 8 new venues
  docs/miami-recreation/handoff-2/nightlife/nightlife-brickell.csv         16 Brickell/Downtown venues
                                                                           (both pushed by Codex to codex/miami-specs-2)
  assets/miami/landmarks.json, buildings.json                              the 10 pinned venues' footprints; OSM outlines
  Overture places 2026-11-18.0 (CDLA-Permissive-2.0, overture_fetch.py)    LOCATOR only: the place at the venue's
                                                                           address picks the footprint, nothing of it ships

Output `assets/miami/nightlife.json` = {meta, items}, PACKET-LOCAL metres (x = E - ORIGIN_E, z = ORIGIN_N - N; a
MIAMI_ORIGIN move never touches it), one item per venue. Fields are documented in meta.fields.

Rules kept here (docs/MIAMI-ISLAND.md sections 5 and 8, the ticket's acceptance criteria):
  - venue names, addresses and 2026 status come only from the operator and state records the CSVs cite (PKT-README-14);
    each row keeps its dated sources so the build tickets re-check status before building (DECO-NL10);
  - closed venues are history, never placed as open (`placement: not-built`); an unverified one is a street front only;
  - a level comes from the published floor; a hotel podium terrace is an upper floor, not a rooftop;
  - names: one parody table (landmarks.DECO_NAMES), checked by tools/miami/src/nightlife.test.ts;
  - footprints are OSM's (via Overture, ODbL), never moved: `site` is the footprint centroid;
  - no image, logo or marketing text is taken: signage notes describe, never quote.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from pathlib import Path

import frame
from landmarks import DECO_NAMES

OUT_FILE = frame.OUT / "nightlife.json"
LANDMARKS_FILE = frame.OUT / "landmarks.json"
BUILDINGS_FILE = frame.OUT / "buildings.json"
DOC_FILE = frame.DOCS / "approximations.md"
OPEN_MARK = "<!-- nightlife:begin (tools/miami/py/nightlife.py rewrites this block) -->"
CLOSE_MARK = "<!-- nightlife:end -->"

H2_COMMIT = "def08960cf98597108df51dc5e6b8f9cfb865a74"   # codex/miami-specs-2 when these CSVs were read (2026-12-12)
PINNED = f"{frame.PACKET_DIR}/nightlife-southbeach.csv"
ADDITIONS = "docs/miami-recreation/handoff-2/nightlife/nightlife-southbeach-additions.csv"
BRICKELL = "docs/miami-recreation/handoff-2/nightlife/nightlife-brickell.csv"
OVERTURE = "Overture Maps places 2026-11-18.0 (CDLA-Permissive-2.0), locator only"
OSM_LICENSE = "ODbL-1.0, © OpenStreetMap contributors, via Overture Maps 2026-11-18.0"
GENERATED = "2026-12-12"
ADDRESS_M = 20.0    # an Overture place on the pavement takes the nearest footprint within this (places.py's rule)
STOREY_M = 2.9      # a venue on floor N needs a footprint whose LiDAR roof is at least (N - 1) storeys up


def min_roof(v: dict) -> float:
    """The lowest roof a floor-numbered venue can sit on or under (0 when it has no floor number)."""
    return STOREY_M * (v["floor"] - 1) if v.get("floor") else 0.0

# One row per venue, in table order. `csv` is the venue's name in its CSV; `loc` the Overture locator (a word of its
# name, its house number); `host` the landmark whose footprint it sits in; `with` another venue it shares a building with
# (venues at one address share one footprint). Level, floor and setting are read from the CSV text and the operator
# pages it cites; where a row's CSV has no column for it, the value is ours (`settingBasis: estimated`).
V = [
    # South Beach, the pinned packet (the 10 keys of landmarks.json)
    dict(key="mangos", csv="Mango's Tropical Cafe", district="south-beach", level="street", floor=None),
    dict(key="m2", csv="M2 Miami", district="south-beach", level="street", floor=None),
    dict(key="twist", csv="Twist South Beach", district="south-beach", level="street", floor=None,
         loc=("twist", "1057")),
    dict(key="palace", csv="Palace Bar & Restaurant", district="south-beach", level="street", floor=None,
         roofTerrace=True, loc=("palace bar", "1052")),
    dict(key="kill-your-idol", csv="Kill Your Idol", district="south-beach", level="street", floor=None,
         loc=("kill your idol", "222")),
    dict(key="lost-weekend", csv="Lost Weekend", district="south-beach", level="street", floor=None,
         loc=("lost weekend", "218")),
    dict(key="clevelander-beach-club", csv="Clevelander Beach Club", district="south-beach", level="street", floor=None,
         host="clevelander"),
    dict(key="club-deuce", csv="Mac's Club Deuce", district="south-beach", level="street", floor=None,
         loc=("club deuce", "222")),
    dict(key="abbey-brewing", csv="The Abbey Brewing Company", district="south-beach", level="street", floor=None,
         loc=("abbey brewing", "1115")),
    dict(key="bodega-south-beach", csv="Bodega Taqueria y Tequila South Beach", district="south-beach", level="street",
         floor=None, loc=("bodega taqueria", "1220")),
    # South Beach, handoff-2 additions
    dict(key="do-not-sit-on-the-furniture", csv="Do Not Sit On The Furniture", district="south-beach", level="street",
         floor=None, loc=("do not sit", "423")),
    dict(key="swizzle", csv="Swizzle Rum Bar & Drinkery", district="south-beach", level="street", floor=None,
         loc=("swizzle rum", "1120")),
    dict(key="serena-moxy", csv="Serena Rooftop at Moxy South Beach", district="south-beach", level="upper-floor",
         floor=2, loc=("moxy", "915")),
    dict(key="upside-moxy", csv="The Upside at Moxy South Beach", district="south-beach", level="rooftop", floor=8,
         loc=("moxy", "915")),
    dict(key="roof-at-esme", csv="The Roof at Esmé", district="south-beach", level="rooftop", floor=None,
         loc=("esmé", "1438")),
    dict(key="rose-bar-delano", csv="Rose Bar at Delano", district="south-beach", level="street", floor=None,
         host="delano"),
    dict(key="medium-cool-shelborne", csv="Medium Cool at The Shelborne", district="south-beach", level="basement",
         floor=None, host="shelborne", movedFrom="medium-cool-gale"),
    dict(key="medium-cool-gale", csv="Medium Cool at the Gale, former location", district="south-beach",
         level="basement", floor=None, loc=("medium cool", "1690"), movedTo="medium-cool-shelborne"),
    # Brickell and Downtown, handoff-2
    dict(key="e11even-miami", csv="E11EVEN Miami", district="downtown", level="street", floor=None, setting="indoor",
         loc=("e11even miami", "29 ")),
    dict(key="club-space", csv="Club Space", district="downtown", level="street", floor=None, setting="both",
         roofTerrace=True, loc=("club space", "34 ")),
    dict(key="floyd", csv="Floyd", district="downtown", level="street", floor=None, setting="indoor",
         share="club-space"),
    dict(key="the-ground", csv="The Ground", district="downtown", level="street", floor=None, setting="indoor",
         share="club-space"),
    dict(key="giselle", csv="Giselle Miami", district="downtown", level="rooftop", floor=None, setting="both",
         share="e11even-miami"),
    dict(key="sugar-east", csv="Sugar", district="brickell", level="rooftop", floor=40, setting="outdoor",
         host="brickell-city-centre-east"),
    dict(key="tea-room-east", csv="Tea Room at EAST Miami", district="brickell", level="upper-floor", floor=40,
         setting="indoor", host="brickell-city-centre-east"),
    dict(key="rosa-sky", csv="Rosa Sky", district="brickell", level="rooftop", floor=22, setting="outdoor",
         loc=("rosa sky", "115")),
    dict(key="area-31", csv="Area 31", district="downtown", level="upper-floor", floor=16, setting="both",
         loc=("area 31", "270")),
    dict(key="kiki-on-the-river", csv="Kiki on the River", district="downtown", level="street", floor=None,
         setting="both", loc=("kiki on the river", "450")),
    dict(key="jolene-sound-room", csv="Jolene Sound Room", district="downtown", level="basement", floor=None,
         setting="indoor", loc=("jolene", "200")),
    dict(key="mode", csv="MODE", district="downtown", level="street", floor=None, setting="indoor",
         loc=("mode downtown", "2 ")),
    dict(key="the-corner", csv="The Corner", district="downtown", level="street", floor=None, setting="indoor",
         loc=("the corner", "1035")),
    dict(key="mama-tried", csv="Mama Tried", district="downtown", level="street", floor=None, setting="indoor",
         loc=("mama tried", "207")),
    dict(key="blackbird-ordinary", csv="Blackbird Ordinary", district="brickell", level="street", floor=None,
         setting="indoor", loc=("blackbird ordinary", "729")),
    dict(key="better-days", csv="Better Days", district="brickell", level="street", floor=None, setting="indoor",
         loc=("better days", "75 ")),
]

# Notes the CSVs carry that a builder needs and the fields above don't hold (facts from the cited pages, our words).
EXTRA_NOTES = {
    "palace": "Operator lists a main bar and a rooftop pool bar: street-level show frontage, with a separate roof bar "
              "(roofTerrace). Model the roof part only after a building survey.",
    "clevelander-beach-club": "The pool deck is at street level (an open courtyard on Ocean Drive), not a roof.",
    "club-space": "Main room plus the covered Terrace on the roof (roofTerrace); Floyd and The Ground are rooms of the "
                  "same complex at the same address.",
    "floyd": "Small room inside the Space complex; which floor it is on is unverified (street assumed).",
    "the-ground": "Ground-level room of the Space complex; no separate exterior was confirmed.",
    "giselle": "Rooftop above E11EVEN (separate arrival address, 15 NE 11th St): it shares the E11EVEN building; its "
               "floor count is unverified.",
    "upside-moxy": "Eighth-floor roof terrace with a shallow lounge pool; Serena is the hotel's second-floor podium "
                   "terrace.",
    "serena-moxy": "A planted second-floor podium terrace: an upper floor, not the roof (The Upside is on the roof).",
    "mode": "Two levels: an upper bar and a lower music room.",
    "medium-cool-shelborne": "Downstairs lounge with its own 18th Street entrance; moved here from the Gale (1690 Collins).",
    "medium-cool-gale": "Closed August 2026; kept as history. The venue moved to the Shelborne (movedTo). Overture still "
                        "lists the old place as open, so places.json may show a bar storefront here: not this venue.",
    "blackbird-ordinary": "Closure announced 2026-12-06; kept as history. Current tenant and signage unverified.",
    "better-days": "Only the 2026 state licence record confirms it; build the street front only until operation is "
                   "confirmed.",
    "kiki-on-the-river": "Licence records can refer to the adjacent 445 address; the operator's venue address is used.",
    "tea-room-east": "Indoor lounge on the 40th floor next to the roof garden (Sugar).",
    "sugar-east": "Roof garden of the EAST hotel, reached by the hotel lifts.",
    "rose-bar-delano": "Lobby bar of the reopened Delano.",
    "roof-at-esme": "Rooftop pool lounge of the Española Way hotel complex; daytime pool access is for hotel guests.",
    "area-31": "Podium terrace below the tower crown, reached by the hotel lifts; river views.",
}

BOILERPLATE = (
    "Supplement to pinned venue record.", "Identity, type and status published.",
    "Signage and placement cue estimated.", "Confidence med.", "Confidence high.", "Confidence low.",
    "Rooftop n.", "Rooftop y.", "Rooftop n for the requested pool party.",
)


class Fail(Exception):
    pass


def read_csv(rel: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO((frame.ROOT / rel).read_text("utf-8-sig")), skipinitialspace=False))


def cue(notes: str, pinned_notes: str | None) -> str:
    """The signage/placement cue of an additions row: its notes without the boilerplate and the pinned text it repeats."""
    s = notes
    if pinned_notes and pinned_notes in s:
        s = s.replace(pinned_notes, "")
    for b in BOILERPLATE:
        s = s.replace(b, "")
    return " ".join(s.split())


def confidence_of(notes: str) -> str | None:
    for c in ("high", "med", "low"):
        if f"Confidence {c}." in notes:
            return c
    return None


def setting_of(v: str) -> str:
    v = v.strip().lower()
    if v not in ("indoor", "outdoor", "both"):
        raise Fail(f"indoor/outdoor {v!r}")
    return v


def status_of(v: str) -> str:
    v = v.strip().lower()
    if v not in ("open", "closed", "unverified"):
        raise Fail(f"status {v!r}")
    return v


# ---- locating -----------------------------------------------------------------------------------------------------
def load_places() -> list[tuple[str, str, float, float]]:
    """Overture place points (name, address, packet-local x, z), from the cached extract (overture_fetch.py)."""
    import overture_fetch as of
    from shapely import wkb
    t = of.load("places", "place")
    if t.num_rows == 0:
        of.fetch("places", "place", frame.sea_bbox_lonlat())
        t = of.load("places", "place")
    out = []
    for r in t.select(["names", "geometry", "addresses"]).to_pylist():
        nm = ((r["names"] or {}).get("primary") or "").lower()
        addr = (((r["addresses"] or [{}])[0] or {}).get("freeform") or "").lower()
        g = wkb.loads(r["geometry"])
        x, z = frame.lonlat_to_local(g.x, g.y)
        out.append((nm, addr, x, z))
    return out


class Footprints:
    def __init__(self, buildings: list[dict]):
        from shapely.geometry import Polygon
        from shapely.strtree import STRtree
        ox, oz = frame.MIAMI_ORIGIN
        self.items = buildings
        self.polys = [Polygon([(x - ox, z - oz) for x, z in b["outline"]], [[(x - ox, z - oz) for x, z in h]
                               for h in b.get("holes") or []]) for b in buildings]
        self.tree = STRtree(self.polys)
        self.by_id = {b["id"]: i for i, b in enumerate(buildings)}

    def at(self, x: float, z: float, max_d: float = ADDRESS_M, roof: float = 0.0):
        """The footprint holding the point, else the nearest within max_d; only footprints whose roof reaches `roof`
        (a place point of a hotel complex often falls in its low front block, not the tower the venue is on)."""
        from shapely.geometry import Point
        p = Point(x, z)
        ok = lambda i: (self.items[i].get("roofM") or 0) >= roof
        hits = [i for i in self.tree.query(p) if self.polys[i].contains(p) and ok(i)]
        if hits:
            return min(hits, key=lambda i: self.polys[i].area), 0.0
        near = [i for i in self.tree.query(p.buffer(max_d)) if ok(i)]
        if not near:
            return None, None
        i = min(near, key=lambda i: self.polys[i].distance(p))
        d = self.polys[i].distance(p)
        return (i, d) if d <= max_d else (None, None)

    def site(self, i: int) -> list[float]:
        poly = self.polys[i]
        c = poly.centroid if poly.centroid.within(poly) else poly.representative_point()
        return [round(c.x, 2), round(c.y, 2)]


def area_of(x: float, z: float) -> tuple[str | None, float]:
    """The MI0 detail area holding a point, or None and the distance to the nearest one's edge."""
    best = (None, float("inf"))
    for name, (x0, z0, x1, z1) in frame.AREAS.items():
        if x0 <= x <= x1 and z0 <= z <= z1:
            return name, 0.0
        d = max(x0 - x, 0, x - x1) ** 2 + max(z0 - z, 0, z - z1) ** 2
        if d ** 0.5 < best[1]:
            best = (None, round(d ** 0.5, 1))
    return best


# ---- build --------------------------------------------------------------------------------------------------------
def build(places=None) -> tuple[dict, dict]:
    pinned = {r["name"]: r for r in read_csv(PINNED)}
    adds = {r["name"]: r for r in read_csv(ADDITIONS)}
    brick = {r["name"]: r for r in read_csv(BRICKELL)}
    if len(pinned) != 10 or len(adds) != 15 or len(brick) != 16:
        raise Fail(f"row counts {len(pinned)}/{len(adds)}/{len(brick)}, expected 10/15/16")
    lm_doc = json.loads(LANDMARKS_FILE.read_text("utf-8"))
    lms = {e["key"]: e for e in lm_doc["items"]}
    bdoc = json.loads(BUILDINGS_FILE.read_text("utf-8"))
    fps = Footprints(bdoc["items"])
    places = load_places() if places is None else places

    used_csv = set()
    items, located = [], {}
    for v in V:
        name = v["csv"]
        if name in pinned:
            src_rows = [("pinned", pinned[name])] + ([("additions", adds[name])] if name in adds else [])
        elif name in adds:
            src_rows = [("additions", adds[name])]
        elif name in brick:
            src_rows = [("brickell", brick[name])]
        else:
            raise Fail(f"{v['key']}: {name!r} is in no CSV")
        used_csv.add(name)
        first = src_rows[0][1]
        add = adds.get(name)
        b = brick.get(name)

        status = status_of(first["status_2026"])
        for _, r in src_rows[1:]:
            if status_of(r["status_2026"]) != status:
                raise Fail(f"{v['key']}: status differs between the pinned and additions rows")
        urls = list(dict.fromkeys(r["source_url"].strip() for _, r in src_rows if r["source_url"].strip()))
        dates = sorted({r["checked_date"].strip() for _, r in src_rows})
        if b:
            setting, setting_basis = v["setting"], "estimated"
            signage, signage_basis = b["signage_notes"].strip(), b["signage_basis"].strip() or "estimated"
            status_basis = b["status_basis"].strip() or "licence-record-only"
            conf = b["confidence"].strip() or None
            typ, area = b["type"].strip(), b["district"].strip()
            notes = [b["notes"].strip()]
        else:
            setting, setting_basis = setting_of(first["indoor/outdoor"]), "published"
            signage = cue(add["notes"], pinned[name]["notes"] if name in pinned else None) if add else None
            signage_basis = "estimated"
            status_basis = "published"
            conf = confidence_of(add["notes"]) if add else None
            typ, area = first["type"].strip(), "South Beach"
            notes = [pinned[name]["notes"].strip()] if name in pinned else []
        if v.get("setting") and not b:
            raise Fail(f"{v['key']}: setting given by hand for a CSV that has it")
        if v["key"] in EXTRA_NOTES:
            notes.append(EXTRA_NOTES[v["key"]])
        notes.append("Status, hours and outdoor operation change: re-check the dated sources before building.")

        placement = {"open": "build", "closed": "not-built", "unverified": "street-front-only"}[status]
        game = DECO_NAMES.get(name)
        if not game:
            raise Fail(f"{v['key']}: no parody for {name!r} in landmarks.DECO_NAMES")

        e = {
            "key": v["key"], "realName": name, "realAddress": first["address"].strip(),
            "district": v["district"], "area": area, "type": typ,
            "status2026": status, "statusEvidenceDate": dates[-1], "statusSources": urls, "statusBasis": status_basis,
            "level": v["level"], "floor": v["floor"], "roofTerrace": bool(v.get("roofTerrace")),
            "setting": setting, "settingBasis": setting_basis,
            "signageNotes": signage or None, "signageBasis": signage_basis,
            "hostLandmark": v.get("host"), "buildingId": None, "siteSource": None, "site": None, "locatedBy": None,
            "sharesBuildingWith": None, "dataArea": None,
            "placement": placement, "formerOf": None, "movedTo": v.get("movedTo"), "movedFrom": v.get("movedFrom"),
            "gameName": game, "confidence": conf, "notes": " ".join(n for n in notes if n),
            "sources": [f"{s}:{p}" for s, p in (("pinned", PINNED), ("additions", ADDITIONS), ("brickell", BRICKELL))
                        if any(k == s for k, _ in src_rows)],
        }
        if v.get("movedTo"):
            e["formerOf"] = v["movedTo"]

        # Footprint: the host landmark's, a venue it shares an address with, its pinned landmark row, or the Overture place.
        fi = how = None
        if v.get("host"):
            h = lms[v["host"]]
            fi = fps.by_id.get(h.get("buildingId"))
            how = f"host landmark {v['host']} ({h.get('buildingId')})"
        elif v.get("share"):
            other = located[v["share"]]
            fi, how = other[0], f"same building as {v['share']} (shared address)"
            e["sharesBuildingWith"] = v["share"]
        elif v["key"] in lms and lms[v["key"]].get("buildingId"):
            fi = fps.by_id.get(lms[v["key"]]["buildingId"])
            how = lms[v["key"]].get("locatedBy") or "landmarks.json footprint"
        if fi is None and v.get("loc"):
            word, num = v["loc"]
            cands = [p for p in places if word in p[0] and p[1].startswith(num.strip()) and
                     (not num.endswith(" ") or p[1].startswith(num))]
            for nm, addr, x, z in cands:
                fi, d = fps.at(x, z, roof=min_roof(v))
                if fi is not None:
                    how = (f"Overture place '{nm}' at {addr}, "
                           f"{'inside' if d == 0 else f'{d:.1f} m from'} the footprint")
                    if min_roof(v) and fps.at(x, z)[0] != fi:
                        how += (f" (the nearest footprint whose LiDAR roof reaches floor {v['floor']}; the place "
                                f"itself falls in {fps.items[fps.at(x, z)[0]]['id']})")
                    break
        # The Overture place cross-checks a footprint located another way (reported, never moves it).
        if fi is not None and v.get("loc") and "Overture" not in (how or ""):
            word, num = v["loc"]
            for nm, addr, x, z in places:
                if word in nm and addr.startswith(num.strip()):
                    j, d = fps.at(x, z)
                    if j is not None and j != fi:
                        how += f"; the Overture place '{nm}' falls in {fps.items[j]['id']} ({d:.1f} m)"
                    break
        if fi is None:
            raise Fail(f"{v['key']}: no footprint (add an address point and list it in approximations.md)")
        if (fps.items[fi].get("roofM") or 0) < min_roof(v):
            raise Fail(f"{v['key']}: floor {v['floor']} on {fps.items[fi]['id']}, roof {fps.items[fi].get('roofM')} m")
        if v.get("share") is None and v.get("host") is None:
            for k, (j, _) in located.items():
                if j == fi and not (v["key"] in ("kill-your-idol", "lost-weekend") and k in ("kill-your-idol", "lost-weekend")):
                    how += f"; same footprint as {k}"
        located[v["key"]] = (fi, how)
        e["buildingId"] = fps.items[fi]["id"]
        e["siteSource"] = "host-landmark" if v.get("host") else "osm-footprint"
        e["site"] = fps.site(fi)
        e["locatedBy"] = how
        area, dist = area_of(*e["site"])
        e["dataArea"] = area
        if area is None:
            e["outsideDataAreaM"] = dist
        items.append(e)

    unused = (set(pinned) | set(adds) | set(brick)) - used_csv
    if unused:
        raise Fail(f"CSV rows with no venue: {sorted(unused)}")
    if len(items) != 34:
        raise Fail(f"{len(items)} venues, expected 34")

    doc = {
        "meta": {
            "description": "Miami nightlife venues (#1334): real address, 2026 status with its dated sources, level, "
                           "setting, signage notes, footprint and parody name. Closed venues are history, never built "
                           "open; an unverified one is a street front only. Read by the MI13 nightlife tickets, the "
                           "crowd anchors, the music bleed and the map POIs.",
            "frame": {
                "origin": "Ocean Drive and 5th Street", "originLonLat": list(frame.ORIGIN_LON_LAT),
                "originUtm17n": [frame.ORIGIN_E, frame.ORIGIN_N],
                "coordinates": "packet-local metres: x = UTM_E - originE (east), z = originN - UTM_N (south); "
                               "world = local + MIAMI_ORIGIN",
            },
            "sources": {
                "pinned": f"{PINNED} @ {frame.PACKET_COMMIT}",
                "additions": f"{ADDITIONS} @ {H2_COMMIT} (codex/miami-specs-2)",
                "brickell": f"{BRICKELL} @ {H2_COMMIT} (codex/miami-specs-2)",
                "footprints": f"assets/miami/buildings.json ({OSM_LICENSE})",
                "locator": OVERTURE,
            },
            "licence": "Venue facts (names, addresses, status, levels) are cited from operator and state records per "
                       "row (statusSources), for facts only: no image, logo or marketing text is copied. Footprint "
                       f"links (buildingId, site) are part of the ODbL database ({OSM_LICENSE}). Overture places "
                       "(CDLA-Permissive-2.0) only located footprints.",
            "generated": GENERATED,
            "generator": "tools/miami/py/nightlife.py",
            "fields": {
                "level": "street | basement | upper-floor | rooftop (a hotel podium terrace is upper-floor)",
                "floor": "published floor number, or null",
                "roofTerrace": "the venue also has a roof terrace besides its main level (Space's Terrace, Palace's "
                               "roof bar)",
                "setting": "indoor | outdoor | both; settingBasis estimated where the CSV has no such column",
                "placement": "build | street-front-only (unverified status) | not-built (closed)",
                "siteSource": "osm-footprint (the footprint the venue's Overture place or landmark row is in) | "
                              "host-landmark (the host hotel's footprint)",
                "site": "the footprint's centroid, packet-local",
                "dataArea": "the MI0 detail area holding the site (outsideDataAreaM when none)",
                "formerOf / movedTo / movedFrom": "the closed old location names the open venue; the open venue "
                                                  "names its old location",
                "gameName": "parody (one table: tools/miami/py/landmarks.py DECO_NAMES); the owner can veto",
            },
        },
        "items": items,
    }
    return doc, {k: v[0] for k, v in located.items()} | {"_fps": fps}


# ---- landmarks.json / buildings.json -------------------------------------------------------------------------------
def patch_landmarks(doc: dict, fps: "Footprints") -> tuple[str, str]:
    """The 10 pinned venues' landmark rows take the nightlife names; the two that had no footprint get it."""
    ox, oz = frame.MIAMI_ORIGIN
    text = LANDMARKS_FILE.read_text("utf-8")
    lm_doc = json.loads(text)
    by = {e["key"]: e for e in doc["items"]}
    for e in lm_doc["items"]:
        n = by.get(e["key"])
        if not n or e.get("kind") != "nightlife":
            continue
        e["gameName"], e["gameNamePending"] = n["gameName"], None
        if not e.get("buildingId"):
            e["site"] = [round(n["site"][0] + ox, 2), round(n["site"][1] + oz, 2)]
            e["siteSource"], e["buildingId"], e["locatedBy"] = "osm-footprint", n["buildingId"], n["locatedBy"]
    lm_doc["meta"]["sources"]["nightlife"] = ("Nightlife names and the two venue footprints MI0 left pending come from "
                                              "assets/miami/nightlife.json (#1334, tools/miami/py/nightlife.py)")
    new_lm = json.dumps(lm_doc, indent=1, ensure_ascii=False) + "\n"

    # buildings.json: `landmark` on a nightlife landmark's footprint that no other landmark claims (as build.py does).
    lines = BUILDINGS_FILE.read_text("utf-8").split("\n")
    claim = {e["buildingId"]: e["key"] for e in lm_doc["items"] if e.get("kind") == "nightlife" and e.get("buildingId")}
    for i, line in enumerate(lines):
        s = line.rstrip(",")
        if not (s.startswith('{"id":"sb-') and '"outline"' in s):
            continue
        x = json.loads(s)
        if x["id"] in claim and not x.get("landmark"):
            x["landmark"] = claim[x["id"]]
            lines[i] = json.dumps(x, ensure_ascii=False, separators=(",", ":")) + ("," if line.endswith(",") else "")
    return new_lm, "\n".join(lines)


# ---- approximations.md ---------------------------------------------------------------------------------------------
def md(s) -> str:
    return str(s if s is not None else "").replace("|", "\\|")


def register(doc: dict) -> str:
    rows = doc["items"]
    out = [OPEN_MARK,
           "### Nightlife venues (#1334, `tools/miami/py/nightlife.py` -> `assets/miami/nightlife.json`)",
           "",
           "The 34 venues of the pinned packet and Codex handoff 2. Status is the CSVs' 2026-12-10 check, copied with "
           "its sources: every build ticket re-checks it before building. Closed venues are kept as history and never "
           "built open; Better Days (state licence only) gets a street front only. Footprints are OSM's (via Overture), "
           "found through the Overture place at the venue's address (a locator only) or the host hotel. What is ours:",
           "",
           "- **Parody names** for the 27 venues the Deco table didn't name (marked *proposed*; the owner can veto). "
           "The seven decided ones are verbatim; the Clevelander's pool deck is now *The Brooklyner Pool Deck* (it was "
           "*The Brooklyner*, the hotel's name).",
           "- **Setting** (indoor/outdoor/both) for the 16 Brickell/Downtown rows: that CSV has no such column; ours "
           "reads the venue type (`settingBasis: estimated`).",
           "- **Signage notes** are the CSVs' descriptions; every one is an estimate except where `signageBasis` says "
           "published. No sign artwork, logo or slogan is copied.",
           "- **Levels without a floor number:** Floyd (a room of the Space complex, floor unverified, street assumed), "
           "Giselle (rooftop above E11EVEN, floor count unverified), The Roof at Esmé (roof, floor unpublished), Medium "
           "Cool's basements, Jolene (basement), MODE (two levels, street entrance).",
           "- **Shared buildings:** Space, Floyd and The Ground share 34 NE 11th St's footprint; Sugar and Tea Room the "
           "EAST hotel's; Giselle sits on E11EVEN's building; Kill Your Idol and Lost "
           "Weekend share one Española Way footprint (as in landmarks.json). The Moxy's place point falls in its low "
           "front block: Serena (second-floor podium terrace) stays there, and The Upside (eighth-floor roof) takes "
           "the nearest Moxy footprint whose LiDAR roof reaches eight storeys (a venue on floor N needs a roof of at "
           "least 2.9 m x (N - 1)). Rosa Sky's place is 19.6 m from the 77 m tower it is given (the nearest that "
           "reaches 22 floors).",
           "- **Medium Cool at the Gale (closed):** Overture still lists the old lounge as open, so `places.json` may "
           "draw a bar storefront at 1690 Collins Avenue. That storefront is a generated tenant, not this venue.",
           "",
           "| Key | Game name | Status | Placement | Level (floor) | Setting | Footprint | Located by |",
           "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    decided = {"mangos", "m2", "twist", "palace", "kill-your-idol", "lost-weekend"}
    for e in rows:
        name = e["gameName"] + ("" if e["key"] in decided else " *(proposed)*")
        lvl = e["level"] + (f" ({e['floor']})" if e["floor"] is not None else "")
        out.append(f"| `{e['key']}` | {md(name)} | {e['status2026']} | {e['placement']} | {lvl} | {e['setting']} | "
                   f"{e['buildingId']} | {md(e['locatedBy'])} |")
    out += ["", CLOSE_MARK]
    return "\n".join(out)


def patch_doc(block: str) -> str:
    text = DOC_FILE.read_text("utf-8")
    if OPEN_MARK in text:
        a = text.index(OPEN_MARK)
        b = text.index(CLOSE_MARK) + len(CLOSE_MARK)
        return text[:a] + block + text[b:]
    return text.rstrip("\n") + "\n\n" + block + "\n"


# ---- plot ------------------------------------------------------------------------------------------------------------
def plot(doc: dict, fps: "Footprints", out_dir: Path) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    out_dir.mkdir(parents=True, exist_ok=True)
    colour = {"open": "#1b9e77", "closed": "#d95f02", "unverified": "#7570b3"}
    views = {
        "south-beach": ("South Beach, 5th to 18th Street", (-1050, 450), (-2250, 60)),
        "park-west-brickell": ("Park West to Brickell", (-7450, -5650), (-1250, 1150)),
    }
    for name, (title, xl, zl) in views.items():
        fig, ax = plt.subplots(figsize=(11, 13) if name == "south-beach" else (13, 15), dpi=110)
        for i, poly in enumerate(fps.polys):
            x0, z0, x1, z1 = poly.bounds
            if x1 < xl[0] or x0 > xl[1] or z1 < zl[0] or z0 > zl[1]:
                continue
            xs, zs = poly.exterior.xy
            ax.fill(xs, zs, color="#d9d9d9", lw=0)
        rows = [e for e in doc["items"] if xl[0] <= e["site"][0] <= xl[1] and zl[0] <= e["site"][1] <= zl[1]]
        hit = {e["buildingId"] for e in rows}
        for bid in hit:
            xs, zs = fps.polys[fps.by_id[bid]].exterior.xy
            ax.fill(xs, zs, color="#9e9e9e", lw=0)
        ax.set_xlim(*xl)
        ax.set_ylim(zl[1], zl[0])   # north up: z grows south
        ax.set_aspect("equal")
        # Labels placed greedily so none overlaps another (venues in one building sit on one point).
        fig.canvas.draw()
        renderer = fig.canvas.get_renderer()
        placed = []
        offsets = [(dx, dy) for r in (10, 26, 42, 58, 74, 90) for dx, dy in
                   ((r, r), (r, -r), (-r, r), (-r, -r), (r, 0), (-r, 0), (0, r), (0, -r))]
        rows = sorted(rows, key=lambda e: (e["site"][1], e["site"][0]))
        for e in rows:
            ax.plot(*e["site"], "o", ms=8, color=colour[e["status2026"]], mec="black", mew=0.6, zorder=3)
            px, py = ax.transData.transform(e["site"])
            from matplotlib.transforms import Bbox
            placed.append(Bbox([[px - 6, py - 6], [px + 6, py + 6]]))
        for e in rows:
            x, z = e["site"]
            lvl = e["level"] + (f" {e['floor']}" if e["floor"] is not None else "")
            label = f"{e['gameName']} ({lvl})"
            kw = dict(textcoords="offset points", va="center", fontsize=8, zorder=4,
                      bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.9))
            for off in offsets + [None]:
                if off is None:   # nowhere free: take the first spot anyway (never drop a venue's label)
                    dx, dy = offsets[0]
                    break
                dx, dy = off
                t = ax.annotate(label, (x, z), xytext=(dx, dy), ha="left" if dx >= 0 else "right", **kw)
                bb = t.get_window_extent(renderer).expanded(1.04, 1.2)
                t.remove()
                if not any(bb.overlaps(o) for o in placed):
                    placed.append(bb)
                    break
            ax.annotate(label, (x, z), xytext=(dx, dy), ha="left" if dx >= 0 else "right",
                        arrowprops=dict(arrowstyle="-", lw=0.5, color="#555555"), **kw)
        for s, c in colour.items():
            ax.plot([], [], "o", color=c, mec="black", label=s)
        ax.legend(loc="lower left", title="2026 status")
        ax.set_title(f"Miami nightlife venues (#1334): {title}\npacket-local metres, north up; venues at their OSM "
                     "footprint centroid")
        fig.tight_layout()
        fig.savefig(out_dir / f"nightlife-{name}.png")
        plt.close(fig)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--plot", type=Path)
    a = ap.parse_args(argv)
    try:
        doc, located = build()
    except Fail as err:
        print(f"nightlife: {err}", file=sys.stderr)
        return 1
    fps = located.pop("_fps")
    text = json.dumps(doc, indent=1, ensure_ascii=False) + "\n"
    new_lm, new_b = patch_landmarks(doc, fps)
    new_doc = patch_doc(register(doc))
    outs = [(OUT_FILE, text), (LANDMARKS_FILE, new_lm), (BUILDINGS_FILE, new_b), (DOC_FILE, new_doc)]
    if a.check:
        bad = [p.name for p, t in outs if not p.exists() or p.read_text("utf-8") != t]
        if bad:
            print(f"nightlife: stale {bad}: run python3 tools/miami/py/nightlife.py", file=sys.stderr)
            return 1
        print("nightlife: up to date")
        return 0
    for p, t in outs:
        p.write_text(t, "utf-8")
    if a.plot:
        plot(doc, fps, a.plot)
    by = {}
    for e in doc["items"]:
        by.setdefault(e["status2026"], 0)
        by[e["status2026"]] += 1
    print(f"nightlife: {len(doc['items'])} venues {by}, {len(text) // 1024} kB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
