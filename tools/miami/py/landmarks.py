"""Landmark table from the research packet's CSVs (docs/MIAMI-ISLAND.md sections 5, 6 and 8 "Names").

    python3 tools/miami/py/landmarks.py

Reads landmarks-southbeach.csv, landmarks-brickell.csv, nightlife-southbeach.csv and tower-roof-controls.csv from
the pinned packet commit and writes:
  .cache/landmarks.json                           facts in packet-local metres (no county ids or county positions);
                                                  build.py adds footprints, converts to world metres and writes assets/miami/landmarks.json
  tools/miami/.cache/landmark-crosscheck.json     county footprint ids, match kinds, county centroids, row notes
                                                  (local cross-check only, never shipped)

Rules kept here:
  - status2026 is a FACT copied verbatim from the packet; appearance is the GAME CHOICE, mapped per the spec.
  - measured roof, published height, planned height and the county 2015 model roof part stay separate fields.
  - a site point ships only when it is a CVU named location point or a NOAA LiDAR roof sample; county-derived
    points go to the cross-check file and the landmark is positioned later from its OSM footprint.
  - game names: South Beach from the Deco District table (docs/PLAN.md), public buildings by their real name,
    every other brand or branded tower null with gameNamePending (the phase whose landmark ticket picks it).
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import re
import sys

import frame

PACKET_URL = f"https://github.com/BigOleHealz/Video-Game/tree/{frame.PACKET_COMMIT}/{frame.PACKET_DIR}"

# Deco District table (docs/PLAN.md, Slice 3): packet name -> parody. Decided; carried over exactly.
DECO_NAMES = {
    "Clevelander South Beach": "The Brooklyner",
    "Hotel Breakwater": "The Breakwaiter",
    "Colony Hotel": "The Coloni",
    "The Carlyle": "The Carlysle",
    "Cardozo Hotel": "The Cardoza",
    "Avalon Hotel": "The Avalone",
    "Hotel Victor": "Hotel Vector",
    "Essex House Hotel": "Essix House",
    "Villa Casa Casuarina": "Casa Casualina",
    "Tides Hotel": "The Tydes",
    "Park Central Hotel": "Park Centrale",
    "Leslie Hotel": "The Lesley",
    "Delano Miami Beach": "The Delayno",
    "National Hotel": "The Nationale",
    "Raleigh Hotel": "The Rally",
    "The Webster": "The Wobster",
    "Marlin Hotel": "The Marlon",
    "Beacon Hotel": "The Deacon",
    "Congress Hotel": "The Congrats",
    # Codex handoff-2 South Beach additions (#1333). Decided in docs/PLAN.md's Deco table, except the four marked
    # "proposed" (chosen by #1333, the owner may veto; docs/miami/approximations.md).
    "Majestic Hotel": "The Majestique",
    "Pelican Hotel": "The Pelicano",
    "Waldorf Towers Hotel": "Wallsdorf Towers",
    "Edison Hotel": "The Addison",
    "Art Deco Welcome Center": "Deco Welcome Center",
    "Winter Haven Hotel": "Winter Heaven",
    "Tiffany Hotel": "The Tiffeny",
    "The Wolfsonian–FIU": "The Wolfsonia",
    "Crescent Hotel": "The Cressent",                                      # proposed
    "Shelborne South Beach": "The Shellborne",                             # proposed
    "Sagamore Hotel": "The Sagamoor",                                      # proposed
    "Fillmore Miami Beach at the Jackie Gleason Theater": "The Fillmoor at the Jackie Gleason Theater",  # proposed
    # nightlife table
    "Mango's Tropical Cafe": "Mangle's Tropical Café",
    "M2 Miami": "M3",
    "Twist South Beach": "Twirl",
    "Palace Bar & Restaurant": "The Palais",
    "Kill Your Idol": "Kill Your Idle",
    "Lost Weekend": "Lost Weakend",
    "Clevelander Beach Club": "The Brooklyner Pool Deck",
    # Nightlife table (#1334): chosen there, the owner may veto (docs/miami/approximations.md, "Nightlife venues").
    "Mac's Club Deuce": "Mack's Club Douce",
    "The Abbey Brewing Company": "The Abbot Brewing Company",
    "Abbey Brewing Company": "The Abbot Brewing Company",                 # Overture's spelling (places.json)
    "Bodega Taqueria y Tequila South Beach": "Botega Taqueria y Mezcal",
    "Bodega Taqueria y Tequila": "Botega Taqueria y Mezcal",              # Overture's spelling
    "Do Not Sit On The Furniture": "Do Not Sit On The Ottoman",
    "Swizzle Rum Bar & Drinkery": "Fizzle Rum Bar & Drinkhouse",
    "Serena Rooftop at Moxy South Beach": "Sirena Terrace at the Proxy",
    "The Upside at Moxy South Beach": "The Upshot at the Proxy",
    "The Roof at Esmé": "The Roof at Elmé",
    "Rose Bar at Delano": "Thorn Bar at the Delayno",
    "Medium Cool at The Shelborne": "Lukewarm at the Shellborne",
    "Medium Cool at the Gale, former location": "Lukewarm at the Gael (former)",
    "E11EVEN Miami": "TW3LVE Miami",
    "Club Space": "Club Void",
    "Floyd": "Lloyd",
    "Floyd Miami": "Lloyd",                                               # Overture's spelling
    "The Ground": "The Bedrock",
    "The Ground Miami": "The Bedrock",                                      # Overture's spelling
    "Giselle Miami": "Gazelle Miami",
    "Sugar": "Spice",
    "Tea Room at EAST Miami": "The Steep Room",
    "Rosa Sky": "Blush Sky",
    "Area 31": "Sector 31",
    "Kiki on the River": "Fifi on the River",
    "Jolene Sound Room": "Darlene Sound Room",
    "MODE": "MOOD",
    "MODE Downtown Miami": "MOOD",                                        # Overture's spelling
    "The Corner": "The Bend",
    "Mama Tried": "Nana Tried",
    "Blackbird Ordinary": "Bluebird Ordinary",
    "Better Days": "Bitter Days",
    # civic brands and naming rights (#1346); public places keep their real names
    "Kaseya Center": "Kasaya Center",
    "Bayside Marketplace": "Baysight Marketplace",
    "News Cafe": "Views Cafe",
}
# Packet landmarks the Deco table lacks: named in their landmark ticket.
SB_PENDING = {"Kent Hotel": "MI6"}   # the three MI13 venues were named by the nightlife table (#1334)

# Public buildings keep their real names (spec 8 "Names").
PUBLIC = {"Freedom Tower", "Stephen P. Clark Center"}
# Hero towers of MI8 and MI9 (spec phase table); the rest of the >=150 m towers are MI10's.
MI8 = {"Miami Tower (former Bank of America Tower)", "Southeast Financial Center", "Four Seasons Hotel Miami",
       "Panorama Tower", "Brickell City Centre (complex)", "Brickell City Centre Rise",
       "Brickell City Centre EAST Miami", "Brickell City Centre Reach", "Icon Brickell North Tower",
       "Icon Brickell South Tower", "Icon Brickell Viceroy / W Miami"}
MI9 = {"Waldorf Astoria Hotel and Residences Miami", "Cipriani Residences Miami", "Baccarat Residences Miami",
       "Okan Tower", "The Residences at 1428 Brickell", "Mercedes-Benz Places"}

KEY_OVERRIDES = {
    "Clevelander South Beach": "clevelander",
    "Hotel Breakwater": "breakwater",
    "Villa Casa Casuarina": "casa-casuarina",
    "Delano Miami Beach": "delano",
    "Hotel Victor": "victor",
    "Essex House Hotel": "essex-house",
    "Mango's Tropical Cafe": "mangos",
    "M2 Miami": "m2",
    "Twist South Beach": "twist",
    "Palace Bar & Restaurant": "palace",
    "Mac's Club Deuce": "club-deuce",
    "The Abbey Brewing Company": "abbey-brewing",
    "Bodega Taqueria y Tequila South Beach": "bodega-south-beach",
    "Miami Tower (former Bank of America Tower)": "miami-tower",
    "Wells Fargo Center (Met 2)": "wells-fargo-center",
    "Four Seasons Hotel Miami": "four-seasons",
    "Brickell City Centre (complex)": "brickell-city-centre",
    "Brickell City Centre EAST Miami": "brickell-city-centre-east",
    "Waldorf Astoria Hotel and Residences Miami": "waldorf-astoria",
    "Cipriani Residences Miami": "cipriani",
    "Baccarat Residences Miami": "baccarat",
    "The Residences at 1428 Brickell": "1428-brickell",
    "Paramount Miami Worldcenter": "paramount-worldcenter",
    "E11EVEN Club Hotel & Residences": "e11even-hotel",
    "E11EVEN Club Residences Beyond": "e11even-beyond",
    "Icon Brickell Viceroy / W Miami": "icon-brickell-viceroy",
    "Epic Residences & Hotel": "epic-residences",
}

# Brickell City Centre shafts: packet row name -> tower-roof-controls.csv name.
BCC_SHAFTS = {"Brickell City Centre Rise": "Rise", "Brickell City Centre EAST Miami": "EAST",
              "Brickell City Centre Reach": "Reach"}

APPEARANCE = {"existing_completed": "existing", "future_complete": "future-complete",
              "cranes_unfinished_floors": "construction", "omit_proposed": "omit"}

COMMONS_FILE = re.compile(r"^https://commons\.wikimedia\.org/wiki/File:")
WORD_NUM = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}


class Fail(Exception):
    pass


def num(s: str):
    s = (s or "").strip()
    return float(s) if s else None


def split_urls(s: str) -> list[str]:
    return [u.strip() for u in (s or "").split("|") if u.strip().startswith("http")]


def slug(name: str) -> str:
    if name in KEY_OVERRIDES:
        return KEY_OVERRIDES[name]
    s = re.sub(r"\(.*?\)", "", name)
    s = re.sub(r"^(Hotel|The)\s+|\s+Hotel$", "", s.strip())
    s = s.replace("&", "and")
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def floors_from(text: str):
    m = re.search(r"\b(\w+)-stor(?:y|ey)\b", text or "", re.I)
    if not m:
        return None
    w = m.group(1).lower()
    return int(w) if w.isdigit() else WORD_NUM.get(w)


def brickell_district(address: str) -> str:
    """South of the Miami River the street grid runs from 5th Street (SE/SW) up; Brickell Avenue/Plaza/Bay Drive
    and the SE 25th Road are Brickell. Everything else in the packet's mainland box is Downtown."""
    a = address
    if re.search(r"Brickell", a):
        return "brickell"
    ordinals = {"fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9, "tenth": 10}
    m = re.match(r"\s*(?:\d+\s+)?S(?:E|W|outheast|outhwest)\s+(\w+)\s+(?:Street|Road)", a, re.I)
    if m:
        w = m.group(1).lower()
        d = re.match(r"(\d+)(?:st|nd|rd|th)?$", w)
        if (int(d.group(1)) if d else ordinals.get(w, 0)) >= 5:
            return "brickell"
    m = re.match(r"\s*(\d+)\s+(?:S|South)\.?\s+Miami\s+Avenue", a, re.I)
    if m and int(m.group(1)) >= 500:
        return "brickell"
    return "downtown"


def base(name, address, district, kind):
    return {
        "key": slug(name), "kind": kind, "district": district, "realName": name, "realAddress": address,
        "gameName": None, "gameNamePending": None,
        "status2026": None, "statusEvidenceDate": None, "statusSources": [],
        "appearance": None, "appearanceSource": None,
        "measuredRoofM": None, "measuredRoofYear": None, "publishedHeightM": None, "publishedHeightType": None,
        "plannedHeightM": None, "county2015RoofPartM": None,
        "style": None, "yearBuilt": None, "yearForecast": None, "floors": None,
        "features": None, "colors": None, "crownNotes": None, "nightNotes": None, "visualRequirements": None,
        "photos": [], "sources": [], "site": None, "siteSource": None,
    }


def name_south_beach(e, name):
    if name in DECO_NAMES:
        e["gameName"] = DECO_NAMES[name]
    else:
        e["gameNamePending"] = SB_PENDING[name]   # KeyError = an unlisted packet row: decide before shipping


def main() -> int:
    sb = list(csv.DictReader(open(frame.packet_file("landmarks-southbeach.csv"), newline="", encoding="utf-8")))
    bk = list(csv.DictReader(open(frame.packet_file("landmarks-brickell.csv"), newline="", encoding="utf-8")))
    nl = list(csv.DictReader(open(frame.packet_file("nightlife-southbeach.csv"), newline="", encoding="utf-8")))
    roofs = {r["name"]: r for r in csv.DictReader(open(frame.packet_file("tower-roof-controls.csv"), newline=""))}
    requirements = frame.packet_file("requirements.md").read_text(encoding="utf-8")

    items, cross = [], {}

    # South Beach hotels. The CSV has no observed_2026_status column, so status2026 and appearance stay null
    # (a status is never invented); the Deco spec decides they are built, MI5/MI6 records the status check.
    for r in sb:
        kind = "retail" if r["name"] == "The Webster" else "hotel"
        e = base(r["name"], r["address"], "south-beach", kind)
        name_south_beach(e, r["name"])
        h, src = num(r["height_m"]), r["height_source"].strip()
        if src == "lidar":
            e["measuredRoofM"], e["measuredRoofYear"] = h, 2021
        elif src == "county":
            e["county2015RoofPartM"] = h
        elif h is not None:
            raise Fail(f"{r['name']}: height {h} with unknown source {src!r}")
        e.update(style=r["style"] or None, yearBuilt=int(r["year"]) if r["year"] else None,
                 floors=floors_from(r["key_features"]), features=r["key_features"] or None,
                 colors=r["colors"] or None,
                 photos=[u for u in split_urls(r["photo_urls"]) if COMMONS_FILE.match(u)],
                 sources=split_urls(r["source_url"]) + [PACKET_URL], siteSource="osm-pending")
        cross[e["key"]] = {"footprint_id": r["footprint_id"] or None,
                           "candidate_footprint_ids": [c for c in r["candidate_footprint_ids"].split("|") if c] or None,
                           "height_source": src or None, "notes": r["notes"]}
        items.append(e)

    # The packet's mandatory anchors are county roof-part centroids: cross-check only.
    for key, xz in {"clevelander": (98.37, -673.52), "breakwater": (84.30, -589.34),
                    "miami-tower": (-5959.72, 313.20)}.items():
        cross.setdefault(key, {})["county_centroid_local"] = list(xz)

    # Nightlife venues.
    for r in nl:
        e = base(r["name"], r["address"], "south-beach", "nightlife")
        name_south_beach(e, r["name"])
        e.update(status2026=r["status_2026"] or None, statusEvidenceDate=r["checked_date"] or None,
                 statusSources=split_urls(r["source_url"]),
                 appearance="existing" if r["status_2026"] == "open" else None,
                 appearanceSource="spec-decision" if r["status_2026"] == "open" else None,
                 features=f"{r['type']}; {r['indoor/outdoor']}", sources=split_urls(r["source_url"]) + [PACKET_URL],
                 siteSource="osm-pending")
        if r["name"] == "Clevelander Beach Club":
            e["hostLandmark"] = "clevelander"
        cross[e["key"]] = {"notes": r["notes"]}
        items.append(e)

    # Brickell and Downtown.
    shafts = []
    for r in bk:
        name = r["name"]
        kind = "public" if name in PUBLIC else "complex" if name == "Brickell City Centre (complex)" else "tower"
        e = base(name, r["address"], brickell_district(r["address"]), kind)
        if name in PUBLIC:
            e["gameName"] = name
        else:
            e["gameNamePending"] = "MI8" if name in MI8 else "MI9" if name in MI9 else "MI10"
        status, prop = r["observed_2026_status"].strip(), r["game_appearance_proposal"].strip()
        e["status2026"], e["statusEvidenceDate"] = status or None, r["status_evidence_date"] or None
        e["statusSources"] = split_urls(r["status_source_url"])
        year = int(r["year"]) if r["year"] else None
        if prop in APPEARANCE:
            e["appearance"], e["appearanceSource"] = APPEARANCE[prop], "packet-proposal"
        elif prop == "undecided":
            # Spec rule: existing massing at its 2021 LiDAR state if built then, else omit.
            stood_2021 = (r["roof_observation_year"].strip() == "2021" or num(r["height_m"]) is not None
                          or (status == "completed" and year is not None and year <= 2021))
            e["appearance"], e["appearanceSource"] = ("existing" if stood_2021 else "omit"), "spec-rule"
        else:
            raise Fail(f"{name}: unknown game_appearance_proposal {prop!r}")
        if name.startswith("Brickell City Centre North Squared"):
            e["appearance"], e["appearanceSource"] = "omit", "spec-decision"   # proposed only (spec 6)

        h = num(r["height_m"])
        if h is not None:
            if "NOAA" not in r["height_source"]:
                raise Fail(f"{name}: height_m {h} not from NOAA ({r['height_source']!r})")
            e["measuredRoofM"] = h
            e["measuredRoofYear"] = int(r["roof_observation_year"]) if r["roof_observation_year"] else 2021
        e["publishedHeightM"] = num(r["published_completed_height_m"])
        e["publishedHeightType"] = r["published_height_type"] or None
        e["plannedHeightM"] = num(r["planned_architectural_height_m"])
        e["county2015RoofPartM"] = num(r["county_2015_model_roof_part_m"])
        e.update(style=r["style"] or None,
                 yearBuilt=year if status == "completed" else None,
                 yearForecast=year if status != "completed" else None,
                 floors=floors_from(r["key_features"]), features=r["key_features"] or None,
                 colors=r["colors"] or None, crownNotes=r["crown_shape"] or None,
                 nightNotes=r["night_lighting"] or None, visualRequirements=r["game_visual_requirements"] or None,
                 photos=[u for u in split_urls(r["photo_urls"]) if COMMONS_FILE.match(u)],
                 sources=list(dict.fromkeys(split_urls(r["source_url"]) + e["statusSources"] + [PACKET_URL])))

        # Position: LiDAR roof sample first (the shaft itself), then the CVU named point; county-derived -> null.
        basis = r["site_location_basis"].strip()
        rx, rz = num(r["roof_sample_x_m"]), num(r["roof_sample_z_m"])
        sx, sz = num(r["site_x_m"]), num(r["site_z_m"])
        if rx is not None and rz is not None:
            e["site"], e["siteSource"] = [round(rx, 2), round(rz, 2)], "lidar-roof-sample"
        elif basis.startswith("CVU named location point") and sx is not None:
            e["site"], e["siteSource"] = [round(sx, 2), round(sz, 2)], "cvu-point"
        elif basis.startswith("County"):
            e["siteSource"] = "county-crosscheck-only"
        else:
            e["siteSource"] = "osm-pending"
        cross[e["key"]] = {"footprint_id": r["footprint_id"] or None,
                           "footprint_match_kind": r["footprint_match_kind"] or None,
                           "site_location_basis": basis or None,
                           "packet_site_local": [sx, sz] if sx is not None else None,
                           "height_source": r["height_source"] or None, "notes": r["notes"]}

        if name in BCC_SHAFTS:
            ctl = roofs[BCC_SHAFTS[name]]
            x, z = frame.utm_to_local(float(ctl["survey_easting_m"]), float(ctl["survey_northing_m"]))
            if abs(x - rx) > 0.05 or abs(z - rz) > 0.05:
                raise Fail(f"{name}: roof control ({x:.2f}, {z:.2f}) != CSV roof sample ({rx}, {rz})")
            if abs(float(ctl["height_above_ground_m"]) - h) > 0.005:
                raise Fail(f"{name}: roof control height {ctl['height_above_ground_m']} != CSV {h}")
            e["complex"] = "brickell-city-centre"
            shafts.append({"key": e["key"], "name": BCC_SHAFTS[name], "site": [round(x, 2), round(z, 2)],
                           "siteSource": "lidar-roof-sample", "measuredRoofM": h,
                           "publishedHeightM": e["publishedHeightM"]})
        items.append(e)

    # Mandarin Oriental (Brickell Key): not a CSV row; the packet's requirements.md records the demolition.
    m = re.search(r"Mandarin Oriental hotel on Brickell Key was demolished ([A-Z][a-z]+ \d+, \d{4})", requirements)
    if not m:
        raise Fail("requirements.md no longer records the Mandarin Oriental demolition")
    urls = re.findall(r"\((https://[^)]+)\)", requirements[m.start():m.start() + 1200])
    e = base("Mandarin Oriental Miami (former hotel)", "500 Brickell Key Drive", "brickell", "hotel")
    e.update(gameNamePending="MI10", status2026="demolished",
             statusEvidenceDate=dt.datetime.strptime(m.group(1), "%B %d, %Y").date().isoformat(),
             statusSources=[u for u in urls if "youtube" in u or "mandarin" in u],
             appearance="cleared-lot", appearanceSource="spec-decision", siteSource="osm-pending",
             features="Former hotel site; two proposed replacement towers stay undecided",
             sources=[u for u in urls if "youtube" in u or "mandarin" in u] + [PACKET_URL])
    e["statusQuote"] = m.group(0)
    items.append(e)

    # Civic landmarks of the Codex lane A drops (#1346): rows come from assets/miami/civic.json (tools/miami/py/codex_civic.py).
    if (frame.OUT / "civic.json").exists():
        import codex_civic

        items += codex_civic.landmark_items()

    # The South Beach additions of Codex handoff 2 (#1333): assets/miami/sb-landmarks.json (codex_sb_landmarks.py) adds
    # its rows (each with its footprint or point preset for build.py) and the three height supplements.
    if (frame.OUT / "sb-landmarks.json").exists():
        import codex_sb_landmarks

        items = codex_sb_landmarks.apply_items(items)

    for e in items:
        if e["key"] == "brickell-city-centre":
            e["shafts"] = shafts

    validate(items)

    meta = {
        "description": "Miami landmark facts (docs/MIAMI-ISLAND.md section 6). status2026 is fact; appearance is "
                       "the game choice. Roof, published, planned and county-model heights are kept apart.",
        "frame": "local metres, origin Ocean Drive and 5th Street, UTM 17N; world = local + MIAMI_ORIGIN",
        "sources": {
            "packet": PACKET_URL,
            "packetCommit": frame.PACKET_COMMIT,
            "files": ["landmarks-southbeach.csv", "landmarks-brickell.csv", "nightlife-southbeach.csv",
                      "tower-roof-controls.csv", "requirements.md"],
            "heights": "NOAA 2021 LiDAR (CC0) roof samples; CVU / operator published heights (facts); "
                       "published heights are facts; county model values are not shipped",
            "positions": "the matched OSM footprint (build.py); CVU points, Overture places and NOAA LiDAR roof samples only locate it. An unmatched landmark keeps its CVU point, listed in the register.",
            "names": "South Beach parodies from docs/PLAN.md Slice 3 (Deco District); public buildings real",
        },
        "generated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "generator": "tools/miami/py/landmarks.py",
    }
    frame.CACHE.mkdir(parents=True, exist_ok=True)
    out = frame.CACHE / "landmarks.json"
    out.write_text(json.dumps({"meta": meta, "items": items}, indent=1, ensure_ascii=False) + "\n", "utf-8")
    frame.CACHE.mkdir(parents=True, exist_ok=True)
    (frame.CACHE / "landmark-crosscheck.json").write_text(
        json.dumps({"packetCommit": frame.PACKET_COMMIT, "items": cross}, indent=1, ensure_ascii=False) + "\n")
    summary(items)
    print(f"\nwrote {out.relative_to(frame.ROOT)} ({len(items)} items) and "
          f"{(frame.CACHE / 'landmark-crosscheck.json').relative_to(frame.ROOT)}")
    return 0


def validate(items):
    errors = []
    keys = [e["key"] for e in items]
    dupes = {k for k in keys if keys.count(k) > 1}
    if dupes:
        errors.append(f"duplicate keys: {sorted(dupes)}")
    by = {e["key"]: e for e in items}
    for e in items:
        if e["appearance"] and not (e["status2026"] or "").strip():
            errors.append(f"{e['key']}: appearance {e['appearance']} without status2026")
        if e["appearance"] and not e["appearanceSource"]:
            errors.append(f"{e['key']}: appearance without appearanceSource")
        if e["gameName"] is None and not e["gameNamePending"]:
            errors.append(f"{e['key']}: no gameName and no gameNamePending")
        if e["site"] is not None and e["siteSource"] not in ("cvu-point", "lidar-roof-sample"):
            errors.append(f"{e['key']}: site from {e['siteSource']}")
        for u in e["photos"]:
            if not COMMONS_FILE.match(u):
                errors.append(f"{e['key']}: non-Commons photo {u}")

    def expect(key, field, value):
        got = by.get(key, {}).get(field)
        if got != value:
            errors.append(f"{key}.{field} = {got!r}, expected {value!r}")

    for k, s in (("waldorf-astoria", "under_construction"), ("baccarat", "under_construction"),
                 ("cipriani", "structurally_topped_out")):
        expect(k, "status2026", s)
        expect(k, "appearance", "future-complete")
    for k in ("okan-tower", "1428-brickell", "mercedes-benz-places"):
        expect(k, "appearance", "construction")
    expect("mandarin-oriental-miami", "appearance", "cleared-lot")
    expect("brickell-city-centre-north-squared", "appearance", "omit")
    for k, f, v in (("clevelander", "measuredRoofM", 20.53), ("breakwater", "measuredRoofM", 15.78),
                    ("carlyle", "measuredRoofM", 16.07), ("miami-tower", "county2015RoofPartM", 184.10),
                    ("miami-tower", "publishedHeightM", 190.5), ("four-seasons", "measuredRoofM", 236.735),
                    ("panorama-tower", "measuredRoofM", 252.04),
                    ("brickell-city-centre-rise", "measuredRoofM", 158.28),
                    ("brickell-city-centre-east", "measuredRoofM", 156.06),
                    ("brickell-city-centre-reach", "measuredRoofM", 158.36),
                    ("clevelander", "gameName", "The Brooklyner"), ("breakwater", "gameName", "The Breakwaiter"),
                    ("colony", "gameName", "The Coloni")):
        expect(k, f, v)
    bcc = by.get("brickell-city-centre", {}).get("shafts") or []
    if [s["measuredRoofM"] for s in bcc] != [158.28, 156.06, 158.36] or any(s["site"] is None for s in bcc):
        errors.append(f"brickell-city-centre shafts wrong: {bcc}")
    if errors:
        raise Fail("validation failed:\n  " + "\n  ".join(errors))


def summary(items):
    from collections import Counter

    for field in ("kind", "district", "appearance", "siteSource", "gameNamePending"):
        print(f"{field:16s}", dict(Counter(str(e[field]) for e in items)))
    print(f"\n{'key':34s} {'status2026':24s} {'appearance':16s} {'roof':>8s} {'pub':>7s} {'plan':>7s} "
          f"{'cty15':>7s}  site")
    spot = ["clevelander", "breakwater", "carlyle", "miami-tower", "four-seasons", "panorama-tower",
            "brickell-city-centre-rise", "brickell-city-centre-east", "brickell-city-centre-reach",
            "waldorf-astoria", "baccarat", "cipriani", "okan-tower", "1428-brickell", "mercedes-benz-places",
            "brickell-city-centre-north-squared", "mandarin-oriental-miami"]
    by = {e["key"]: e for e in items}
    f = lambda v: "-" if v is None else f"{v:g}"
    for k in spot:
        e = by[k]
        print(f"{k:34s} {str(e['status2026']):24s} {str(e['appearance']):16s} {f(e['measuredRoofM']):>8s} "
              f"{f(e['publishedHeightM']):>7s} {f(e['plannedHeightM']):>7s} {f(e['county2015RoofPartM']):>7s}  "
              f"{e['site']} {e['siteSource']}")


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Fail as err:
        print(f"landmarks.py: {err}", file=sys.stderr)
        sys.exit(1)
