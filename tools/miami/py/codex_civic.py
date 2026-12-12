"""Ingest of the Codex LANE A (civic landmarks) research drops: tickets #1346 (Part B), #1432-#1435, #1474-#1478,
#1244, #1273, #1247, #1250 and the venue layouts of #1334 (docs/miami/ROADMAP.md section 5).

    python3 tools/miami/py/codex_civic.py              # write assets/miami/civic.json and merge the new landmark rows
    python3 tools/miami/py/codex_civic.py --no-merge   # civic.json only
    python3 tools/miami/py/codex_civic.py --local DIR  # read the handoff folders from DIR instead of git (tests, offline)

Reads through `codex_sources` (git blobs of the lane's newest branch, never a checked-out raw folder). When a newer
branch (6a, ...) lands, add it to `codex_sources.LANES["a"]` and run this again: every table is resolved to its
newest version, so the output is deterministic (sorted, no timestamps except `meta.generated`, which only moves when
the data does).

Output `assets/miami/civic.json`, packet-local metres (worked out in world metres against the placed buildings.json, then
written back through frame.unplace, #1644), arrays only (no dict keyed by landmark id, so no
key trips the data-rights test):
    landmarks     rows merged into landmarks.json (landmarks.py appends them; build.py attaches `civicBuildingId`)
    facades       one record per site: floors, floor-to-floor, podium, colours, signature features, status, notes
    footprints    every OSM outline of the packet: its buildings.json id (or its own outline when it is outside
                  buildings.json), LiDAR roof, ground, and the measured deviation from buildings.json (<= 0.5 m)
    siteFeatures  sculptures, canopies, pools, paths, bridges...; finControls and canopyControls (Convention Center);
                  deckElevations (1111 Lincoln Road); venueLayouts (nightlife rooms)
    photos        a REFERENCE register only (URL, licence, author, view, quality). No image bytes, ever.
    tickets       per build ticket: ready or partial, the fields it can use, the open gaps
    heightNotes   the Courthouse height reconciliation and other flagged heights
    meta.rejected what was dropped and why (county-derived values, non-photos, duplicates, bad licences)

Rules kept here:
  - County-derived values never ship (docs/MIAMI-ISLAND.md section 5). A value whose only source URL is a county
    document is dropped and counted; a county URL next to a clean one is stripped; sentences that quote the county's
    figures are cut out of notes. The Courthouse's 110.03 m (a county facilities plan figure) is dropped this way.
  - Heights: our NOAA 2021 LiDAR first. A published height is shipped only for a building finished or altered after
    2021 (none of the civic sites), so `publishedHeightM` stays empty except 1111 Lincoln Road's city figure, kept as a
    comparison. The courthouse crown apex (LiDAR return cluster plus the National Register's 336 ft) is a separate flagged
    field, never the roof.
  - Photos never ship, only references. NOAA orthophoto tiles and renderings are kept as references flagged
    `not-a-photo`; rows with a licence outside CC0 / public domain / CC BY / CC BY-SA are dropped.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import codex_sources as cs
import frame

OUT_FILE = frame.OUT / "civic.json"
LANDMARKS_FILE = frame.OUT / "landmarks.json"
BUILDINGS_FILE = frame.OUT / "buildings.json"
DOC_FILE = frame.DOCS / "approximations.md"
ORIGIN = frame.MIAMI_ORIGIN
DEV_LIMIT_M = 0.5
ALLOWED_LICENCE = re.compile(r"^(CC0 1\.0|Public domain|CC BY(-SA)? \d\.\d)$")
OPEN_MARK = "<!-- codex-civic:begin -->"
CLOSE_MARK = "<!-- codex-civic:end -->"

# ---- names -------------------------------------------------------------------------------------------------------
# Public places keep their real names; brands and naming rights get a parody from the ONE table in landmarks.py
# (DECO_NAMES, looked up by real name). Rows listed here only fix the real name and key.
KEYS_NAMED = {"news-cafe": "News Cafe"}
BRAND = {"kaseya-center", "bayside-marketplace", "news-cafe"}

# ---- build tickets -----------------------------------------------------------------------------------------------
# status: ready = a facade row, a footprint, heights and the site features the ticket needs are all in civic.json;
# partial = a named gap blocks part of the build (listed), the rest can start.
TICKETS = [
    {"ticket": 1432, "title": "Convention Center", "landmarks": ["miami-beach-convention-center"], "status": "partial",
     "fields": ["facades", "footprints (uncut OSM outline, outside buildings.json: ships its own)", "finControls",
                "canopyControls", "siteFeatures"],
     "gaps": ["as-built fin schedule and east glass-to-tip depth unverified", "west canopy maximum extent open",
              "outline reaches north of the playable boundary: scope decision is the build ticket's",
              "no podium height (blank in the facade row)"]},
    {"ticket": 1433, "title": "New World Center and SoundScape", "landmarks": ["new-world-center", "soundscape-park"],
     "status": "ready", "fields": ["facades", "footprints", "siteFeatures (projection wall, lawn)", "photos"],
     "gaps": ["curtain-wall sill elevations and secondary grid", "no podium height"]},
    {"ticket": 1434, "title": "City Hall, Holocaust Memorial, Botanical Garden",
     "landmarks": ["miami-beach-city-hall", "old-city-hall", "holocaust-memorial", "miami-beach-botanical-garden"],
     "status": "partial", "fields": ["facades", "footprints", "siteFeatures (hand, pool, colonnade, pond)", "photos"],
     "gaps": ["City Hall has no open-licence ground photo (aerial crop only)", "memorial education center profile",
              "colonnade endpoints and column spacing", "garden pond banks and depth"]},
    {"ticket": 1435, "title": "1111 Lincoln Road", "landmarks": ["1111-lincoln-road"], "status": "ready",
     "fields": ["facades", "footprints (main garage plus the low auxiliary outer)", "deckElevations", "siteFeatures",
                "photos"],
     "gaps": ["deck elevations are estimates (+-0.9 m)", "no daylight street-level photo set"]},
    {"ticket": 1244, "title": "Views Cafe (800 Ocean Drive)", "landmarks": ["news-cafe"], "status": "partial",
     "fields": ["landmark row", "facades", "footprints", "photos", "venueLayouts"],
     "gaps": ["no current floor plan after the 2023 reopening (2008 plan only)", "no reusable night front photo",
              "upper-level and awning heights unsurveyed"]},
    {"ticket": 1273, "title": "Police HQ", "landmarks": ["miami-beach-police-hq"], "status": "partial",
     "fields": ["facades", "footprints", "siteFeatures (hq-old-city-hall-gap)", "photos"],
     "gaps": ["the 15.31 m gap to Old City Hall is kept as mapped (open paved approach in the 2023 ortho): the wall or "
              "connector alignment is unverified", "no side or night photo"]},
    {"ticket": 1474, "title": "Kaseya Center arena and plaza", "landmarks": ["kaseya-center"], "status": "ready",
     "fields": ["facades", "footprints (bowl plus the three east wings)", "siteFeatures", "photos"],
     "gaps": ["stair risers, skylight diameters", "northeast wing program", "the 1929 Sears tower has no footprint: see "
              "the Arsht siteFeatures"]},
    {"ticket": 1475, "title": "PAMM, Frost Science, Museum Park", "landmarks": ["perez-art-museum", "frost-science",
                                                                              "maurice-a-ferre-park"],
     "status": "partial", "fields": ["facades", "footprints (shared shell, parts, extra OSM roofs)", "siteFeatures "
                                      "(hanging gardens, canopy, Gulf Stream cone)", "photos"],
     "gaps": ["pavilion-to-part mapping open", "no night photos of the built museums", "individual hanger positions"]},
    {"ticket": 1476, "title": "Bayside Marketplace and marina", "landmarks": ["bayside-marketplace"], "status": "ready",
     "fields": ["facades", "footprints (two halls, point pavilion, basin, pier)", "siteFeatures", "photos"],
     "gaps": ["the Hard Rock Cafe point closed 2026-08-19: successor and guitar sign unverified", "slip layout"]},
    {"ticket": 1477, "title": "Flagler Street core", "landmarks": ["olympia-theater", "alfred-i-dupont-building",
                                                                 "miami-dade-county-courthouse"],
     "status": "ready", "fields": ["facades", "footprints (Olympia office front plus auditorium)", "siteFeatures "
                                    "(marquee, blade sign)", "heightNotes (courthouse crown)", "photos"],
     "gaps": ["courthouse: LiDAR roof 89.45 m is a stepped-roof tread, the crown apex is 102.4 m: build the "
              "pyramid between them", "no night photos"]},
    {"ticket": 1478, "title": "Arsht Center", "landmarks": ["adrienne-arsht-center"], "status": "ready",
     "fields": ["facades", "footprints (two halls plus the high roof part)", "siteFeatures (bridge, Sears tower)",
                "photos"],
     "gaps": ["bridge clearance 6.1 +-0.6 m is estimated", "tower crown profile"]},
    {"ticket": 1247, "title": "Mango's", "landmarks": ["mangos"], "status": "partial",
     "fields": ["facades", "footprints", "venueLayouts", "photos"],
     "gaps": ["no current licensed exterior photo", "dance-floor geometry estimated from the 2024 filing"]},
    {"ticket": 1250, "title": "Palace", "landmarks": ["palace"], "status": "partial",
     "fields": ["facades", "footprints", "venueLayouts", "photos"],
     "gaps": ["no current ground-level photo of 1052 Ocean", "built canopy depth open"]},
    {"ticket": 1332, "title": "Landmark table", "landmarks": [], "status": "ready",
     "fields": ["landmarks (20 new rows with buildingId, measuredRoofM, features, visualRequirements, photos)"], "gaps": []},
    {"ticket": 1334, "title": "Nightlife interiors", "landmarks": [], "status": "partial",
     "fields": ["venueLayouts (43 rows across the Ocean Drive and downtown venues)", "photos (venue interiors)"],
     "gaps": ["current plans for Twist, Kill Your Idol, Sugar, Kiki and Club Space unverified"]},
]
TICKET_OF = {lm: t["ticket"] for t in TICKETS for lm in t["landmarks"]}

PUBLIC_KIND = {"kaseya-center": "venue", "bayside-marketplace": "venue", "news-cafe": "venue"}
STATUS_FALLBACK = "unverified"

# Which building a landmark sits on (buildings.json id; `part` is the OSM part inside it). Everything else of the
# landmark (secondary outlines) is listed in `buildingIds`.
MAIN = {
    "kaseya-center": ("dt-w25312625", None),
    "perez-art-museum": ("dt-w1381279639", "pt-w484587327"),
    "frost-science": ("dt-w1381279639", "pt-w484587349"),
    "bayside-marketplace": ("dt-r7417722", None),
    "adrienne-arsht-center": ("dt-w314061996", None),
    "miami-dade-county-courthouse": ("dt-w294683600", None),
    "alfred-i-dupont-building": ("dt-w467891295", None),
    "olympia-theater": ("dt-w467892172", None),
    "new-world-center": ("sb-w277037894", None),
    "miami-beach-city-hall": ("sb-w296949744", None),
    "old-city-hall": ("sb-w436108380", None),
    "1111-lincoln-road": ("sb-w297682282", None),
    "miami-beach-police-hq": ("sb-w435512779", None),
    "miami-beach-post-office": ("sb-w316984493", None),
    "news-cafe": ("sb-w380861924", None),
}
# Landmarks already in landmarks.json (facade records only).
EXISTING = {"mangos", "palace"}
# Landmark with no facade row but a footprint (the packet's "footprint only" instruction).
FOOTPRINT_ONLY = {"miami-beach-post-office": ("Miami Beach Main Post Office", "1300 Washington Avenue", "south-beach")}

# Facade columns whose value is owned by a *_source_url column: the value goes when every one of its URLs is a county's.
VALUE_OF_SOURCE = {
    "floors_source_url": ["floors"], "floor_to_floor_source_url": ["floor_to_floor_m"],
    "podium_height_source_url": ["podium_height_m"], "ground_floor_source_url": ["ground_floor_use"],
    "status_source_url": ["observed_2026_status"], "roof_reference_source_url": ["roof_reference_m"],
    "visual_source_url": ["setbacks", "window_pattern", "glass_tint", "main_colours_hex", "signature_features"],
}
COUNTY_SENTENCE = re.compile(r"(?<!Dade )\bCounty\b|(?<!Dade )\bcounty\b|miamidade")


# ---- reading -------------------------------------------------------------------------------------------------------
class Reader:
    """Newest-wins tables (`cs.resolve`) plus layered tables (oldest to newest, rows merged by key)."""

    def __init__(self, local: Path | None):
        self.local = local
        self.newest = cs.resolve("a")
        self._all: dict[str, list[cs.Source]] | None = None
        self.used: dict[str, str] = {}

    def versions(self, logical: str) -> list[cs.Source]:
        if self._all is None:
            self._all = {}
            for branch in cs.LANES["a"]:
                ref = cs._ref(branch)
                out = subprocess.run(["git", "ls-tree", "-r", "--name-only", ref, "--", cs.HANDOFF_ROOT], cwd=cs.ROOT,
                                     check=True, capture_output=True, text=True).stdout
                for path in out.splitlines():
                    parts = path[len(cs.HANDOFF_ROOT) + 1:].split("/")
                    if len(parts) < 3 or not parts[0].startswith("handoff-") or "method" in parts:
                        continue
                    m = cs._VER.match(parts[-1])
                    if not m:
                        continue
                    name = "/".join(parts[1:-1] + [m.group("stem") + m.group("ext")])
                    self._all.setdefault(name, []).append(
                        cs.Source(name, ref, path, parts[0], int(m.group("v") or 1)))
        found = {(s.handoff, s.version): s for s in self._all.get(logical, [])}
        return [found[k] for k in sorted(found, key=lambda k: (cs._handoff_order(k[0]), k[1]))]

    def src(self, logical: str) -> cs.Source:
        if logical not in self.newest:
            raise SystemExit(f"codex_civic: {logical} is missing from lane a")
        self.used[logical] = f"{self.newest[logical].handoff} v{self.newest[logical].version}"
        return self.newest[logical]

    def rows(self, logical: str) -> list[dict[str, str]]:
        return cs.read_csv(self.src(logical), self.local)

    def layered(self, logical: str, key, last: int | None = None, need_col: str | None = None) -> list[dict[str, str]]:
        """Every version oldest to newest (or the `last` n); a newer row replaces an older one with the same key.
        `need_col` skips versions whose table lacks that column (a differently shaped newer table is read elsewhere)."""
        merged: dict = {}
        used = []
        vs = self.versions(logical)
        if need_col:
            vs = [s for s in vs if need_col in (cs.read_csv(s, self.local) or [{}])[0]]
        for s in (vs[-last:] if last else vs):
            for r in cs.read_csv(s, self.local):
                merged[key(r)] = {**merged.get(key(r), {}), **r}
            used.append(f"{s.handoff} v{s.version}")
        self.used[logical] = " + ".join(used)
        return list(merged.values())

    def json(self, logical: str):
        return cs.read_json(self.src(logical), self.local)

    def text(self, logical: str) -> str:
        return self.src(logical).text(self.local)


# ---- helpers -------------------------------------------------------------------------------------------------------
def num(s) -> float | None:
    s = (s or "").strip() if isinstance(s, str) else s
    if s in ("", None):
        return None
    try:
        return round(float(s), 4)
    except ValueError:
        return None


def world(x: float, z: float) -> list[float]:
    return [round(x + ORIGIN[0], 2), round(z + ORIGIN[1], 2)]


def urls(s: str | None) -> list[str]:
    return [u.strip() for u in (s or "").split("|") if u.strip().startswith("http")]


def clean_text(s: str, counter: Counter, where: str) -> str:
    """Cut out sentences that quote county documents or figures."""
    if not s or not COUNTY_SENTENCE.search(s):
        return s
    kept = []
    for sent in re.split(r"(?<=[.;])\s+", s):
        if COUNTY_SENTENCE.search(sent):
            counter["countyNoteSentences"] += 1
            counter[f"noteSentence:{where}"] += 1
        else:
            kept.append(sent)
    return " ".join(kept)


class Rejects:
    def __init__(self):
        self.values: list[dict] = []
        self.counts: Counter = Counter()
        self.photos: list[dict] = []

    def value(self, landmark: str, field: str, value, why: str):
        # the dropped value itself is never written out
        self.values.append({"landmark": landmark, "field": field, "why": why})
        self.counts["countyValues"] += 1


def scrub_row(row: dict[str, str], landmark: str, rej: Rejects) -> dict[str, str]:
    """County-derived columns of one facade row: strip county URLs; drop a value whose every source was county's."""
    row = dict(row)
    for col, fields in VALUE_OF_SOURCE.items():
        raw = urls(row.get(col))
        if not raw:
            continue
        keep = [u for u in raw if not cs.is_county(u)]
        if len(keep) != len(raw):
            rej.counts["countyUrls"] += len(raw) - len(keep)
            if not keep:
                for f in fields:
                    if row.get(f, "") != "":
                        rej.value(landmark, f, row[f], "only source is a county document")
                        row[f] = ""
        row[col] = "|".join(keep)
    for col in list(row):
        if col.endswith("_source_url") and col not in VALUE_OF_SOURCE:
            raw = urls(row[col])
            keep = [u for u in raw if not cs.is_county(u)]
            rej.counts["countyUrls"] += len(raw) - len(keep)
            row[col] = "|".join(keep)
    for col in ("notes", "floor_to_floor_notes", "podium_height_notes", "setbacks", "window_pattern",
                "observed_2026_status", "status_basis"):
        if row.get(col):
            row[col] = clean_text(row[col], rej.counts, landmark)
    return row


def strip_county_urls(s: str | None, rej: Rejects) -> list[str]:
    raw = urls(s)
    keep = [u for u in raw if not cs.is_county(u)]
    rej.counts["countyUrls"] += len(raw) - len(keep)
    return keep


# ---- footprints ----------------------------------------------------------------------------------------------------
def signed_area(ring) -> float:
    return sum(x0 * z1 - x1 * z0 for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1])) / 2


def footprints(r: Reader, buildings: dict, rej: Rejects) -> list[dict]:
    from shapely.geometry import LinearRing, Point

    gj = r.json("landmarks/civic-footprints-additions.geojson")
    by_id = {b["id"]: b for b in buildings["items"]}
    by_id.update({p["id"]: p for p in buildings["parts"]})
    by_osm = {b["osm"]: b for b in buildings["items"]}
    out = []
    for ft in gj["features"]:
        p = ft["properties"]
        ring = [world(x, z) for x, z in ft["geometry"]["coordinates"][0][:-1]]
        if signed_area(ring) > 0:
            ring.reverse()   # tests expect the buildings.json winding (negative area on x east, z south)
        bid = p.get("footprint_id")
        rec = {"landmark": p["landmark_id"], "osm": p["osm_way"], "buildingId": bid, "role": p.get("geometry_role"),
               "contextOnly": bool(p.get("context_only")),
               "roofM": p.get("roof_m"), "roofTopM": p.get("roof_top_m"), "roofBasis": p.get("roof_basis"),
               "groundNavd88": p.get("ground_m_navd88")}
        pub = p.get("published_height_m")
        if pub is not None:
            srcs = urls(p.get("published_height_source_url"))
            if any(cs.is_county(u) for u in srcs) and not any(not cs.is_county(u) for u in srcs):
                rej.value(p["landmark_id"], "published_height_m", pub, "only source is a county facilities plan")
                pub = None
            else:
                rec["publishedHeightM"] = pub
                rec["publishedHeightSource"] = "city of Miami Beach zoning FAQ"
                rec["publishedHeightNote"] = clean_text(p.get("published_height_note") or "", rej.counts, p["landmark_id"])
        if rec["buildingId"] is None and p["osm_way"] in by_osm:
            rec["buildingId"] = by_osm[p["osm_way"]]["id"]
        match = by_id.get(rec["buildingId"]) if rec["buildingId"] else None
        if match:
            a = LinearRing(ring)
            b = LinearRing(match["outline"])
            dev = max(max(b.distance(Point(v)) for v in ring), max(a.distance(Point(v)) for v in match["outline"]))
            rec["deviationM"] = round(dev, 3)
            rec["inBuildings"] = True
            if match.get("roofM") is not None and rec["roofM"] is not None:
                rec["buildingsRoofM"] = match["roofM"]
        else:
            rec["buildingId"] = None
            rec["inBuildings"] = False
            rec["outline"] = ring   # OSM outline from the packet, outside buildings.json
        out.append({k: v for k, v in rec.items() if v is not None and v != ""})
    out.sort(key=lambda f: (f["landmark"], f["osm"], f.get("buildingId", "")))
    return out


def centroid(ring):
    from shapely.geometry import Polygon

    poly = Polygon(ring)
    c = poly.centroid if poly.centroid.within(poly) else poly.representative_point()
    return [round(c.x, 2), round(c.y, 2)]


# ---- photos --------------------------------------------------------------------------------------------------------
PHOTO_FLAGS = [
    (r"predate", "predates-current-design"), (r"postcard", "historic-postcard"), (r"branding", "old-branding"),
    (r"\bdistant\b", "distant"), (r"historical (interior|bar)|interior details", "interior-only"),
    (r"unverified", "partly-unverified"), (r"early concept|published rendering", "rendering"),
]


def photos(r: Reader, rej: Rejects) -> list[dict]:
    srcs = [("photos/landmark-photos-additions.csv", "photo"), ("photos/landmark-photo-gap-additions.csv", "photo"),
            ("photos/nightlife-exterior-photo-additions.csv", "photo"), ("interiors/venue-photo-additions.csv", "photo")]
    out: dict[tuple, dict] = {}
    for logical, _ in srcs:
        key_of = lambda x: (x["landmark_id"], x["photo_url"])
        # 6a+ photo files are deltas: the last two versions are layered (newer row wins); older v1/v2 were superseded on purpose.
        rows = r.layered(logical, key_of) if logical.startswith("interiors") else r.layered(logical, key_of, last=3)
        for row in rows:
            key = (row["landmark_id"], row["photo_url"])
            if cs.is_county(*row.values()):
                rej.counts["photosCounty"] += 1
                rej.photos.append({"landmark": row["landmark_id"], "url": row["photo_url"], "why": "county marker"})
                continue
            if not ALLOWED_LICENCE.match(row["licence"].strip()):
                rej.counts["photosBadLicence"] += 1
                rej.photos.append({"landmark": row["landmark_id"], "url": row["photo_url"], "why": f"licence {row['licence']!r}"})
                continue
            if key in out:
                rej.counts["photosDuplicate"] += 1
                continue
            note = f"{row.get('notes', '')} {row.get('verified_note', '')}"
            flags = sorted({f for pat, f in PHOTO_FLAGS if re.search(pat, note, re.I)})
            year = int(row["year_taken"]) if (row.get("year_taken") or "").isdigit() else None
            if year is None:
                flags.append("no-year")
            elif year < 2011:
                flags.append("old-photo")
            bad = row.get("verified_http", "200") != "200" or ".tif" in row["photo_url"].lower() or "blob.core.windows.net" in row["photo_url"]
            strong = [f for f in flags if f not in ("old-photo", "no-year")]
            quality = "not-a-photo" if bad else "doubtful" if (row["confidence"] != "high" or strong) else "good"
            out[key] = {"landmark": row["landmark_id"], "kind": "photo", "url": row["photo_url"], "view": row["view"],
                        "year": year, "licence": row["licence"].strip(), "licenceUrl": row["licence_url"],
                        "author": row["artist"], "attribution": row["attribution_text"],
                        "confidence": row["confidence"], "quality": quality, "flags": sorted(set(flags)),
                        "register": logical.split("/")[-1]}
    # NOAA orthophoto crops and the published rendering: references, flagged not-a-photo.
    for row in r.rows("photos/landmark-ortho-references.csv"):
        out[(row["landmark_id"], row["tile_url"])] = {
            "landmark": row["landmark_id"], "kind": "ortho-tile", "url": row["tile_url"], "view": "aerial",
            "adjacentTile": row.get("adjacent_tile_url") or None, "year": int(row["capture_date"][:4]),
            "licence": row["licence"], "licenceUrl": row["licence_url"], "author": row["artist"],
            "attribution": row["attribution_text"], "confidence": "high", "quality": "not-a-photo", "flags": ["noaa-tile"],
            "crop": [world(num(row["crop_xmin_m"]), num(row["crop_zmin_m"])),
                          world(num(row["crop_xmax_m"]), num(row["crop_zmax_m"]))],
            "register": "landmark-ortho-references.csv"}
        rej.counts["noaaTileRowsFlagged"] += 1
    for row in r.rows("photos/photo-gap-rendering-references.csv"):
        out[(row["landmark_id"], row["source_url"])] = {
            "landmark": row["landmark_id"], "kind": row["kind"], "url": row["source_url"], "view": row["view"],
            "year": int(row["publication_year"]) if row["publication_year"].isdigit() else None,
            "licence": row["licence"], "licenceUrl": row["licence_url"], "author": row["creator_credit"],
            "attribution": row["attribution_text"], "confidence": "low", "quality": "not-a-photo", "flags": ["rendering"],
            "register": "photo-gap-rendering-references.csv"}
        rej.counts["renderingRowsFlagged"] += 1
    # The original 4a audit listed the NOAA tiles as photographs: count what 5a took out of the register.
    ver = r.rows("photos/landmark-photo-verification.csv")
    keep_urls = {(k[0], k[1]) for k in out}
    rej.counts["auditRowsSuperseded"] = sum(1 for v in ver if (v["landmark_id"], v["photo_url"]) not in keep_urls)
    return sorted(out.values(), key=lambda p: (p["landmark"], p["kind"], p["view"], p["url"]))


# ---- facades -------------------------------------------------------------------------------------------------------
def measure(row: dict, col: str, extra=()):
    v = num(row.get(col))
    if v is None:
        return None
    rec = {"m": v, "basis": row.get(col.replace("_m", "") + "_basis") or None}
    for name, c in extra:
        if num(row.get(c)) is not None:
            rec[name] = num(row.get(c))
    return {k: x for k, x in rec.items() if x is not None}


def facades(r: Reader, rej: Rejects) -> tuple[list[dict], dict[str, dict]]:
    out, raw = [], {}
    nc = {x["footprint_id"]: x for x in r.rows("landmarks/news-cafe-landmark.csv")}
    for row0 in r.rows("facades/landmark-facades-additions.csv"):
        lid = row0["landmark_id"]
        row = scrub_row(row0, lid, rej)
        raw[lid] = row
        status = row["observed_2026_status"] or STATUS_FALLBACK
        srcs = {}
        for col, fields in list(VALUE_OF_SOURCE.items()) + [("appearance_source_url", ["appearance"]), ("identity_source_url", ["identity"])]:
            if row.get(col):
                srcs[col.replace("_source_url", "")] = row[col].split("|")
        rec = {
            "id": lid, "name": row["name"], "address": row["address"], "district": row["district"],
            "identityBasis": row["identity_basis"], "confidence": row["confidence"],
            "floors": int(row["floors"]) if row["floors"].isdigit() else None, "floorsBasis": row["floors_basis"] or None,
            "floorToFloor": measure(row, "floor_to_floor_m", [("uncertaintyM", "floor_to_floor_uncertainty_m"),
                                                              ("minM", "floor_to_floor_min_m"), ("maxM", "floor_to_floor_max_m")]),
            "podium": measure(row, "podium_height_m", [("uncertaintyM", "podium_height_uncertainty_m")]),
            "setbacks": row["setbacks"] or None, "windowPattern": row["window_pattern"] or None,
            "glassTint": row["glass_tint"] or None,
            "colours": [c for c in row["main_colours_hex"].split() if c.startswith("#")],
            "signatureFeatures": row["signature_features"] or None, "visualBasis": row["visual_basis"] or None,
            "groundFloorUse": row["ground_floor_use"] or None,
            "status2026": status, "appearanceProposal": row["game_appearance_proposal"] or None,
            "roofReference": ({"m": num(row["roof_reference_m"]), "type": row["roof_reference_type"],
                               "basis": row["roof_reference_basis"]} if num(row["roof_reference_m"]) is not None else None),
            "notes": row["notes"] or None, "sources": srcs,
        }
        for k in ("floorToFloor", "podium"):
            if rec[k] is None:
                rec[k] = None
        if rec["podium"] is None:
            rec["gaps"] = ["podium height blank in the research"]
        if lid == "news-cafe" and "sb-w380861924" in nc:
            n = nc["sb-w380861924"]
            rec["openedYear"] = int(n["year"])
            rec["style"] = n["style"]
            rec["featuresNote"] = n["key_features"]
        out.append({k: v for k, v in rec.items() if v is not None and v != [] and v != {}})
    out.sort(key=lambda f: f["id"])
    return out, raw


# ---- site features, controls, layouts ------------------------------------------------------------------------------
def site_features(r: Reader, rej: Rejects) -> list[dict]:
    rows = r.layered("facades/civic-site-features-additions.csv", lambda x: x["feature_id"], need_col="feature")
    out = []
    for row in rows:
        if cs.is_county(*row.values()):   # whole feature row cites a county source
            rej.counts["siteFeatureRows"] += 1
            continue
        x, z = num(row["x_m"]), num(row["z_m"])
        rec = {"landmark": row["landmark_id"], "id": row["feature_id"], "feature": row["feature"], "kind": row["kind"],
               "xz": world(x, z) if x is not None and z is not None else None,
               "lengthM": num(row["length_m"]), "widthM": num(row["width_m"]), "heightM": num(row["height_m"]),
               "colour": row["colour_hex"] or None, "material": row["material"] or None, "basis": row["basis"],
               "confidence": row["confidence"], "positionUncertaintyM": num(row["uncertainty_m"]),
               "lengthUncertaintyM": num(row.get("length_uncertainty_m")), "widthUncertaintyM": num(row.get("width_uncertainty_m")),
               "heightUncertaintyM": num(row.get("height_uncertainty_m")), "heightMinM": num(row.get("min_height_m")),
               "heightMaxM": num(row.get("max_height_m")), "scope": row.get("extent_scope") or None,
               "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]) or None,
               "sources": strip_county_urls(row["source_url"], rej)}
        out.append({k: v for k, v in rec.items() if v is not None and v != []})
    out.sort(key=lambda f: (f["landmark"], f["id"]))
    return out


def site_controls(r: Reader, rej: Rejects) -> list[dict]:
    """6a point controls (colonnade ends, Frost tank/oculus): the v4 site-features table has a different shape, so it is its own list."""
    out = []
    for s in r.versions("facades/civic-site-features-additions.csv"):
        rows = cs.read_csv(s, r.local)
        if not rows or "control" not in rows[0]:
            continue
        r.used["facades/civic-site-features-additions.csv (controls)"] = f"{s.handoff} v{s.version}"
        for row in rows:
            if cs.is_county(*row.values()):
                rej.counts["siteFeatureRows"] += 1
                continue
            x, z = num(row["x_m"]), num(row["z_m"])
            rec = {"landmark": row["landmark_id"], "feature": row["feature_id"], "control": row["control"], "kind": row["kind"],
                   "xz": world(x, z) if x is not None and z is not None else None,
                   "allowanceM": num(row["horizontal_allowance_m"]), "dimensionM": num(row["dimension_m"]),
                   "dimensionKind": row["dimension_kind"] or None, "basis": row["basis"],
                   "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]) or None,
                   "sources": strip_county_urls(row["source_url"], rej)}
            out.append({k: v for k, v in rec.items() if v is not None and v != []})
    return sorted(out, key=lambda c: (c["landmark"], c["feature"], c["control"]))


def floor_intervals(r: Reader, rej: Rejects) -> list[dict]:
    out = []
    for row in r.rows("facades/section-floor-intervals.csv"):
        out.append({"landmark": row["landmark_id"], "part": row["subassembly"], "interval": row["interval"],
                    "m": num(row["metres"]), "readAllowanceM": num(row["read_allowance_m"]), "basis": row["basis"],
                    "sources": strip_county_urls(row["source_url"], rej)})
    return out


def projection_controls(r: Reader, rej: Rejects) -> list[dict]:
    out = []
    # 6a (v4) and 7a (v5) are deltas: layered by control id, newer wins.
    for row in r.layered("facades/convention-center-projections.csv", lambda x: x["control_id"]):
        rec = {"landmark": row["landmark_id"], "id": row["control_id"], "facade": row["facade"], "station": row["station"],
               "kind": row["dimension_kind"], "depthM": num(row["depth_m"]), "uncertaintyM": num(row["uncertainty_m"]),
               "basis": row["basis"], "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]),
               "sources": strip_county_urls(row["source_url"], rej)}
        out.append({k: v for k, v in rec.items() if v is not None and v != []})
    return sorted(out, key=lambda x: x["id"])


def facade_rhythm(r: Reader, rej: Rejects) -> list[dict]:
    """7a: measured window-opening spacing (Miami Beach Police HQ), estimated from open panoramas."""
    if "facades/police-facade-rhythm.csv" not in r.newest:
        return []
    out = []
    for row in r.rows("facades/police-facade-rhythm.csv"):
        out.append({"landmark": row["landmark_id"], "id": row["control_id"], "facade": row["facade"], "feature": row["feature"],
                    "spacingM": num(row["spacing_m"]), "allowanceM": num(row["allowance_m"]), "intervals": num(row["sample_intervals"]),
                    "basis": row["basis"], "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]),
                    "sources": strip_county_urls(row["source_url"], rej)})
    return sorted(out, key=lambda x: x["id"])


def fin_controls(r: Reader, rej: Rejects):
    fins = []
    for row in r.rows("facades/convention-center-fin-controls.csv"):
        a = (num(row["x_start_m"]), num(row["z_start_m"]))
        b = (num(row["x_end_m"]), num(row["z_end_m"]))
        rec = {"landmark": row["landmark_id"], "id": row["control_id"], "facade": row["facade"], "kind": row["control_kind"],
               "start": world(*a) if None not in a else None, "end": world(*b) if None not in b else None,
               "positionAllowanceM": num(row["position_allowance_m"]), "finSpacingM": num(row["fin_spacing_m"]),
               "finLeanNorthDeg": num(row["fin_lean_north_deg"]), "projectionM": num(row["projection_m"]),
               "projectionMinM": num(row["projection_min_m"]), "projectionMaxM": num(row["projection_max_m"]),
               "basis": row["projection_basis"], "confidence": row["confidence"],
               "reference": row["reference"] or None, "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]),
               "sources": strip_county_urls(row["source_url"], rej)}
        fins.append({k: v for k, v in rec.items() if v is not None and v != []})
    canopy = []
    for row in r.rows("facades/convention-center-west-canopy.csv"):
        rec = {"landmark": row["landmark_id"], "id": row["control_id"], "facade": row["facade"], "sheet": row["sheet"],
               "station": row["station"], "kind": row["dimension_kind"], "depthM": num(row["depth_m"]),
               "uncertaintyM": num(row["uncertainty_m"]), "basis": row["basis"],
               "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]), "sources": strip_county_urls(row["source_url"], rej)}
        canopy.append({k: v for k, v in rec.items() if v is not None and v != []})
    decks = []
    for row in r.rows("facades/lincoln-road-deck-elevations.csv"):
        rec = {"landmark": row["landmark_id"], "id": row["deck_id"], "level": row["level"],
               "aboveGradeM": num(row["elevation_above_grade_m"]), "navd88M": num(row["elevation_m_navd88"]),
               "basis": row["basis"], "confidence": row["confidence"], "uncertaintyM": num(row["uncertainty_m"]),
               "notes": clean_text(row["notes"], rej.counts, row["landmark_id"]), "sources": strip_county_urls(row["source_url"], rej)}
        decks.append({k: v for k, v in rec.items() if v is not None and v != []})
    return (sorted(fins, key=lambda x: x["id"]), sorted(canopy, key=lambda x: x["id"]),
            sorted(decks, key=lambda x: (x["landmark"], x["aboveGradeM"] if x.get("aboveGradeM") is not None else 0, x["id"])))


def venue_layouts(r: Reader, rej: Rejects) -> list[dict]:
    rows = r.layered("interiors/venue-layout-additions.csv", lambda x: (x["venue_id"], x["room"], x["element"]))
    out = []
    for row in rows:
        if cs.is_county(*row.values()):
            rej.counts["venueLayoutRows"] += 1
            continue
        rec = {"venue": row["venue_id"], "room": row["room"], "element": row["element"],
               "position": row["position_in_room"] or None, "size": row["size_m"] or None,
               "ceilingHeightM": num(row["ceiling_height_m"]), "basis": row["basis"], "confidence": row["confidence"],
               "notes": clean_text(row["notes"], rej.counts, row["venue_id"]) or None,
               "sources": strip_county_urls(row["source_url"], rej)}
        out.append({k: v for k, v in rec.items() if v is not None and v != []})
    out.sort(key=lambda v: (v["venue"], v["room"], v["element"]))
    return out


# ---- landmark rows -------------------------------------------------------------------------------------------------
def landmark_rows(fac: list[dict], raw: dict, fps: list[dict], sites: list[dict], phs: list[dict], r: Reader,
                  rej: Rejects) -> list[dict]:
    from landmarks import COMMONS_FILE, DECO_NAMES, PACKET_URL, base

    nc = r.rows("landmarks/news-cafe-landmark.csv")[0]
    by_fp: dict[str, list[dict]] = {}
    for f in fps:
        by_fp.setdefault(f["landmark"], []).append(f)
    rows = []
    for f in fac:
        lid = f["id"]
        if lid in EXISTING:
            continue
        real = KEYS_NAMED.get(lid, f["name"])
        kind = PUBLIC_KIND.get(lid, "public")
        e = base(real, f["address"], f["district"], kind)
        e["key"] = lid
        e.pop("county2015RoofPartM", None)
        if real in DECO_NAMES:
            e["gameName"] = DECO_NAMES[real]
        elif lid in BRAND:
            raise SystemExit(f"codex_civic: brand {real!r} has no parody in landmarks.DECO_NAMES")
        else:
            e["gameName"] = real          # public places keep their real names
        mine = by_fp.get(lid, [])
        main_id, part = MAIN.get(lid, (None, None))
        main_fp = next((x for x in mine if x.get("buildingId") == (part or main_id)), None)
        meas = f.get("roofReference")
        if meas and meas["basis"] == "measured":
            e["measuredRoofM"], e["measuredRoofYear"] = meas["m"], 2021
        elif main_fp and main_fp.get("roofM") is not None:
            e["measuredRoofM"], e["measuredRoofYear"] = main_fp["roofM"], 2021
        pubs = [x["publishedHeightM"] for x in mine if x.get("publishedHeightM")]
        if pubs:
            e["publishedHeightM"], e["publishedHeightType"] = pubs[0], "city zoning FAQ (comparison only; LiDAR roof stands)"
        status = f["status2026"]
        e["status2026"] = status
        e["statusEvidenceDate"] = "2026-12-11"
        e["statusSources"] = f.get("sources", {}).get("status", [])
        e["appearance"], e["appearanceSource"] = "existing", "codex-5a-proposal"
        e["style"] = f.get("style")
        e["floors"] = f.get("floors")
        e["features"] = f.get("signatureFeatures")
        e["colors"] = " ".join(f.get("colours", [])) or None
        vr = [f"{lab}: {f[k]}" for lab, k in (("Setbacks", "setbacks"), ("Windows", "windowPattern"), ("Glass", "glassTint"),
                                               ("Ground floor", "groundFloorUse")) if f.get(k)]
        e["visualRequirements"] = " | ".join(vr) or None
        e["signatureFeatures"] = f.get("signatureFeatures")
        e["siteFeatures"] = sorted(s["id"] for s in sites if s["landmark"] == lid)
        e["photos"] = sorted({p["url"] for p in phs if p["landmark"] == lid and p["kind"] == "photo"
                              and p["quality"] != "not-a-photo" and COMMONS_FILE.match(p["url"])})
        src = sorted({u for fld in f.get("sources", {}).values() for u in fld if u.startswith("http")})[:6]
        e["sources"] = src + [PACKET_URL.replace(frame.PACKET_COMMIT, "codex/miami-specs-5a").replace(
            "docs/miami-recreation/data", "docs/miami-recreation")]
        e["civicBuildingId"] = main_id
        if part:
            e["civicPartId"] = part
        ids = sorted({x["buildingId"] for x in mine if x.get("buildingId") and x["buildingId"] not in (main_id, part)})
        if ids:
            e["buildingIds"] = ids
        e["ticket"] = TICKET_OF.get(lid)
        e["origin"] = "codex-civic"
        if lid == "news-cafe":
            e["style"] = nc["style"]
            e["features"] = nc["key_features"]
            e["colors"] = nc["colors"]
            e["yearBuilt"] = None
            e["openedYear"] = int(nc["year"])
        if lid == "miami-dade-county-courthouse":
            e["crownApexM"], e["crownApexBasis"] = 102.4, "LiDAR return cluster (+-0.5 m) and the National Register's 336 ft"
            e["heightNote"] = ("LiDAR roof P90 89.45 m is a stepped-roof tread; roofTop 96.67 m; cupola apex 102.4 m. "
                               "A larger overall figure from a county document is not shipped.")
        rows.append(e)
    # footprint-only landmark (post office)
    for lid, (real, addr, dist) in FOOTPRINT_ONLY.items():
        e = base(real, addr, dist, "public")
        e["key"], e["gameName"] = lid, real
        e.pop("county2015RoofPartM", None)
        main_id, _ = MAIN[lid]
        fp = next(x for x in by_fp[lid] if x.get("buildingId") == main_id)
        e["measuredRoofM"], e["measuredRoofYear"] = fp["roofM"], 2021
        e["status2026"], e["statusEvidenceDate"] = "operating", "2026-12-11"
        e["appearance"], e["appearanceSource"] = "existing", "codex-5a-footprint-only"
        e["features"] = "Historic post office (Carl Fisher's branch is a different building on West Avenue). Footprint only."
        e["sources"] = ["https://www.openstreetmap.org/way/316984493", "https://tools.usps.com/locations/details/1372882"]
        e["civicBuildingId"] = main_id
        e["ticket"] = None
        e["origin"] = "codex-civic"
        rows.append(e)
    for e in rows:
        e["site"] = None
        if not e.get("civicBuildingId"):
            outs = [x["outline"] for x in by_fp.get(e["key"], []) if x.get("outline") and not x.get("contextOnly")]
            site = [x["outline"] for x in by_fp.get(e["key"], []) if x.get("outline")]
            e["outlineSite"] = centroid(site[0]) if site else None   # world centroid, outside buildings.json
        e["siteSource"] = "osm-pending"
    rows.sort(key=lambda e: (e["ticket"] or 0, e["key"]))
    return rows


# ---- height notes ----------------------------------------------------------------------------------------------------
def height_notes(r: Reader, rej: Rejects) -> list[dict]:
    md = r.text("landmarks/courthouse-height-reconciliation.md")
    got = re.search(r"Use \*\*([\d.]+) m above the 4a ground datum\*\*", md)
    apex = float(got.group(1)) if got else None
    ctl = {m.group(1).strip().strip("*"): m.group(2) for m in re.finditer(r"^\| ([^|]+?) \| \**([^|*]+)\**? \| ", md, re.M)}
    note = {
        "landmark": "miami-dade-county-courthouse", "rule": "LiDAR first; a published height only for a building changed after 2021",
        "lidarRoofP90M": 89.45, "lidarDenseUpperM": 96.67, "crownApexM": apex, "crownApexAllowanceM": 0.5,
        "parapetLedgeM": [87.3, 87.6], "lowerShoulderM": [79.6, 81.1],
        "publishedFigureM": None, "publishedFigureDropped": "a larger overall figure from a county document is not shipped; the National "
                                                              "Register gives 336 ft = 102.41 m above the street",
        "use": "roof stays 89.45 m (buildings.json); build the stepped pyramid from the parapet ledge to the 102.4 m cap",
        "controls": {k: v for k, v in ctl.items() if k in ("Lower tower shoulder", "4a roof P90", "Cupola apex")},
        "flag": "published-vs-LiDAR disagreement, resolved by the reconciliation note (5a)"}
    rej.counts["heightFiguresDropped"] += 1
    return [note]


# ---- assembly --------------------------------------------------------------------------------------------------------
def build(local: Path | None = None) -> dict:
    r = Reader(local)
    rej = Rejects()
    buildings = frame.load_placed(BUILDINGS_FILE)        # the research is checked in world metres
    fps = footprints(r, buildings, rej)
    fac, raw = facades(r, rej)
    sites = site_features(r, rej)
    fins, canopy, decks = fin_controls(r, rej)
    controls = site_controls(r, rej)
    intervals = floor_intervals(r, rej)
    projections = projection_controls(r, rej)
    rhythm = facade_rhythm(r, rej)
    layouts = venue_layouts(r, rej)
    phs = photos(r, rej)
    rows = landmark_rows(fac, raw, fps, sites, phs, r, rej)
    notes = height_notes(r, rej)
    # per-landmark photo coverage
    cover = {}
    for p in phs:
        if p["quality"] != "not-a-photo":
            cover.setdefault(p["landmark"], Counter())[p["view"]] += 1
    rej_summary = {
        "droppedRows": 0, "droppedValues": rej.counts["countyValues"], "strippedSourceUrls": rej.counts["countyUrls"],
        "cutNoteSentences": rej.counts["countyNoteSentences"], "droppedPhotoRows": rej.counts["photosCounty"],
        "droppedSiteFeatureRows": rej.counts["siteFeatureRows"], "droppedVenueLayoutRows": rej.counts["venueLayoutRows"],
        "values": sorted(rej.values, key=lambda v: (v["landmark"], v["field"])),
        "photosDropped": rej.photos, "photosBadLicence": rej.counts["photosBadLicence"],
        "photoDuplicates": rej.counts["photosDuplicate"],
        "noaaTileRowsFlaggedNotAPhoto": rej.counts["noaaTileRowsFlagged"],
        "renderingRowsFlaggedNotAPhoto": rej.counts["renderingRowsFlagged"],
        "auditRowsSuperseded": rej.counts["auditRowsSuperseded"],
    }
    quality = Counter(p["quality"] for p in phs)
    devs = [f["deviationM"] for f in fps if "deviationM" in f]
    counts = {"landmarks": len(rows), "facades": len(fac), "footprints": len(fps), "footprintsInBuildings": len(devs),
              "maxFootprintDeviationM": max(devs), "siteFeatures": len(sites), "finControls": len(fins),
              "canopyControls": len(canopy), "siteControls": len(controls), "floorIntervals": len(intervals), "projectionControls": len(projections), "facadeRhythm": len(rhythm), "deckElevations": len(decks), "venueLayouts": len(layouts),
              "photoReferences": len(phs), "photoQuality": dict(sorted(quality.items()))}
    meta = {
        "description": "Civic landmark research of the Codex lane A drops (docs/miami/ROADMAP.md section 5): facade records, "
                       "site features, fin and canopy controls, venue layouts, footprint checks and a photo REFERENCE "
                       "register. Packet-local metres; x east, z south. No image bytes ship.",
        "frame": frame.FRAME,
        "generator": "tools/miami/py/codex_civic.py",
        "sources": {"branch": cs.LANES["a"][-1], "tables": dict(sorted(r.used.items())),
                    "geometry": "OpenStreetMap contributors (ODbL 1.0) via Overture Maps 2026-11-18.0",
                    "heights": "NOAA 2021 Miami-Dade ITD LiDAR (CC0); NOAA 2023 orthophoto (CC0)",
                    "rule": "LiDAR first; published heights only for buildings changed after 2021 (none here)"},
        "counts": counts, "rejected": rej_summary,
        "photoCoverage": [{"landmark": k, "views": dict(sorted(v.items()))} for k, v in sorted(cover.items())],
    }
    return {"meta": meta, "tickets": TICKETS, "landmarks": rows, "facades": fac, "footprints": fps, "siteFeatures": sites,
            "finControls": fins, "canopyControls": canopy, "siteControls": controls, "floorIntervals": intervals, "projectionControls": projections, "facadeRhythm": rhythm, "deckElevations": decks, "venueLayouts": layouts,
            "photos": phs, "heightNotes": notes}


def write_civic(doc: dict) -> bool:
    """Write civic.json (packet-local: a copy of the world-metre doc through frame.unplace); keep the old `generated`
    stamp when nothing else changed."""
    doc = frame.unplace(json.loads(json.dumps(doc)), OUT_FILE)
    old = None
    if OUT_FILE.exists():
        old = json.loads(OUT_FILE.read_text("utf-8"))
        doc["meta"]["generated"] = old["meta"].get("generated")
    cmp_old = json.dumps({**old, "meta": {k: v for k, v in old["meta"].items() if k != "generated"}}, sort_keys=True) if old else None
    cmp_new = json.dumps({**doc, "meta": {k: v for k, v in doc["meta"].items() if k != "generated"}}, sort_keys=True)
    if cmp_old != cmp_new or not doc["meta"].get("generated"):
        doc["meta"]["generated"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    text = json.dumps(doc, indent=1, ensure_ascii=False, sort_keys=True) + "\n"
    changed = not OUT_FILE.exists() or OUT_FILE.read_text("utf-8") != text
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(text, "utf-8")
    return changed


# ---- merge into landmarks.json / buildings.json ------------------------------------------------------------------------
def landmark_items(doc: dict | None = None) -> list[dict]:
    """The rows landmarks.py appends (read from civic.json so a full rebuild needs no Codex access)."""
    doc = doc or json.loads(OUT_FILE.read_text("utf-8"))
    return [dict(e) for e in doc["landmarks"]]


def merge(doc: dict) -> dict:
    """What landmarks.py + build.py do for the civic rows, applied to the shipped files in place. Idempotent."""
    from shapely.geometry import Polygon

    lm_doc = json.loads(LANDMARKS_FILE.read_text("utf-8"))
    with open(BUILDINGS_FILE) as f:
        lines = f.read().split("\n")
    # buildings.json: one item per line (build.py write()); only the `landmark` field changes.
    ids = {}
    parsed: dict[int, dict] = {}
    for i, line in enumerate(lines):
        s = line.rstrip(",")
        if s.startswith('{"id":"') and '"outline"' in s:
            try:
                x = json.loads(s)
            except ValueError:
                continue
            parsed[i] = x
            ids[x["id"]] = i
    new_keys = {e["key"] for e in doc["landmarks"]}
    items = [x for x in lm_doc["items"] if x["key"] not in new_keys]
    claimed = {x["buildingId"]: x["key"] for x in items if x.get("buildingId")}
    added = []
    for src in doc["landmarks"]:
        e = dict(src)
        bid = e.pop("civicBuildingId", None)
        e.pop("outlineSite", None)
        part = e.pop("civicPartId", None)
        e["buildingId"], e["locatedBy"] = None, None
        if bid and bid in ids:
            b = parsed[ids[bid]]
            poly = Polygon([frame.placed_pair(x, z) for x, z in b["outline"]])     # world, as `doc` is
            c = poly.centroid if poly.centroid.within(poly) else poly.representative_point()
            e["site"], e["siteSource"] = [round(c.x, 2), round(c.y, 2)], "osm-footprint"
            e["buildingId"] = bid
            e["locatedBy"] = "Codex civic research (OSM footprint named by the 5a footprint packet)"
            if part:
                e["partId"] = part
        elif src.get("outlineSite"):
            e["site"], e["siteSource"] = src["outlineSite"], "osm-outline"
        added.append(e)
    # `landmark` on the main footprint, first claimant wins (build.py's lm_by_fp)
    for line_no, x in parsed.items():
        if x.get("landmark") in new_keys:
            del x["landmark"]
    for e in added:
        bid = e["buildingId"]
        if bid and bid not in claimed:
            claimed[bid] = e["key"]
            parsed[ids[bid]]["landmark"] = e["key"]
    for line_no, x in parsed.items():
        last = lines[line_no].endswith(",")
        lines[line_no] = json.dumps(x, ensure_ascii=False, separators=(",", ":")) + ("," if last else "")
    BUILDINGS_FILE.write_text("\n".join(lines), "utf-8")
    lm_doc["items"] = items + frame.unplace({"items": added}, LANDMARKS_FILE)["items"]     # packet-local on disk
    lm_doc["meta"]["sources"]["civic"] = "Codex lane A civic research (assets/miami/civic.json); OSM outlines, NOAA 2021 LiDAR, venue and architect pages. No county data."
    LANDMARKS_FILE.write_text(json.dumps(lm_doc, indent=1, ensure_ascii=False) + "\n", "utf-8")
    return {"landmarksAdded": len(added), "located": sum(1 for e in added if e["buildingId"])}


def write_register(doc: dict) -> None:
    c, rej = doc["meta"]["counts"], doc["meta"]["rejected"]
    L = [OPEN_MARK,
         "- **Civic landmarks (#1346, `tools/miami/py/codex_civic.py` -> `assets/miami/civic.json`, Codex handoffs 4a and 5a).** "
         f"{c['landmarks']} landmark rows, {c['facades']} facade records, {c['siteFeatures']} site features, "
         f"{c['footprints']} OSM outlines ({c['footprintsInBuildings']} attached to `buildings.json`, largest deviation "
         f"{c['maxFootprintDeviationM']} m), {c['photoReferences']} photo references ({c['photoQuality']}); no image bytes ship.",
         "- Civic roofs are our NOAA 2021 LiDAR (class-6 P90 minus class-2 P50) as the research measured them; they equal the "
         "`buildings.json` roofs. Published heights are not used: no civic site was finished or altered after 2021.",
         "- **Courthouse crown:** `buildings.json` roof 89.45 m is a stepped-roof tread; the cupola apex 102.4 m (+-0.5 m, LiDAR return "
         "cluster plus the National Register's 336 ft) is `heightNotes` in `civic.json`. A larger overall figure from a county document is "
         "**not shipped** (county-derived); MI10 builds the pyramid from the 87.3-87.6 m ledge to the apex.",
         "- **Police HQ and Old City Hall** stay 15.31 m apart as mapped (open paved approach in the 2023 ortho; a connector, if any, is "
         "unverified): feature `hq-old-city-hall-gap`.",
         "- **Estimated in the research (not measured):** podium heights are blank for most sites; floor-to-floor values carry their "
         "own uncertainty; site-feature positions and sizes read from the orthophoto or drawings are estimates (see each row's `basis`, "
         "`positionUncertaintyM`); the Convention Center fin projection (0.99 m, band 0.89-1.09 m) and east canopy depth (18-23 m) are "
         "scaled from drawings and the aerial; 1111 Lincoln Road deck elevations are +-0.9 m estimates; the Arsht bridge clearance "
         "6.1 +-0.6 m is estimated.",
         f"- **Rejected under the county rule:** {rej['droppedValues']} values dropped (listed in `civic.json` `meta.rejected`), "
         f"{rej['strippedSourceUrls']} county URLs stripped, {rej['cutNoteSentences']} note sentences cut.",
         "- **Photos:** references only. NOAA orthophoto tiles and the one published rendering are flagged `not-a-photo`; rows with "
         "confidence below high or a stale-design flag are `doubtful`.",
         "- The generated **Landmarks** table above lists these rows after the next full `build.py` run.",
         CLOSE_MARK]
    text = DOC_FILE.read_text("utf-8")
    block = "\n".join(L) + "\n"
    if OPEN_MARK in text:
        text = re.sub(re.escape(OPEN_MARK) + r".*?" + re.escape(CLOSE_MARK) + r"\n", lambda _: block, text, flags=re.S)
    else:
        text = text.rstrip("\n") + "\n" + block
    DOC_FILE.write_text(text, "utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--no-merge", action="store_true", help="write civic.json only")
    ap.add_argument("--local", type=Path, help="read the handoff folders from this directory instead of git")
    args = ap.parse_args()
    doc = build(args.local)
    changed = write_civic(doc)
    c = doc["meta"]["counts"]
    print(f"civic.json: {'updated' if changed else 'unchanged'} ({OUT_FILE.stat().st_size // 1024} KB)")
    print(json.dumps(c, indent=1))
    print("rejected:", json.dumps({k: v for k, v in doc["meta"]["rejected"].items() if not isinstance(v, list)}))
    if not args.no_merge:
        print("merge:", merge(doc))
        write_register(doc)
    return 0


if __name__ == "__main__":
    sys.exit(main())
