"""Ingest the Codex lane B research drops (handoff-4b/5b/6b) into the Miami data pipeline (ticket #1345, roadmap 5b row).

    python3 codex_appearance.py [--local DIR] [--out DIR]

Writes (re-runnable, deterministic: sorted keys, one `generated` date taken from the newest `verified_date` in the inputs):
  assets/miami/appearance.json    night looks (+ hero), lifeguard paint, shaft shapes with fallbacks, construction stages,
                                  downtown-6th height verification
  assets/miami/transit.json       Metromover/Metrorail stations with order and platform levels
  assets/miami/photo-register.json  REFERENCE-ONLY photo register (URLs and flags, never image bytes) + per-landmark coverage
  assets/miami/photo-credits.json author, licence and source per used photo id (for the in-game credits, #1558)

Rules: county-derived values never ship (codex_sources.reject_county / is_county: rows citing county GIS are dropped, county
URLs inside citation fields are stripped, and a platform level whose only basis is a county document is blanked). Photos never ship.
Only files from the handoff-4b/5b/6b folders are read; handoff-2 is another agent's.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote

from codex_sources import Source, is_county, read_csv, resolve, reject_county
from frame import FRAME, ROOT

OUT_DIR = ROOT / "assets" / "miami"
LANE_FOLDERS = ("handoff-4b", "handoff-5b", "handoff-6b", "handoff-7b")
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
URL_FIELD = re.compile(r"url|source", re.I)

# identity_status (Codex subject audits) -> quality flags. HARD flags make a row unusable.
HARD = {"not-a-photo", "subject-mismatch"}
STATUS_FLAGS = {
    "tile-only": ["not-a-photo"], "source-tile": ["not-a-photo"], "no-building-visible": ["subject-mismatch"],
    "visual-mismatch": ["subject-mismatch"],
    "site-only": ["site-only"], "site_only": ["site-only"],
    "visual-context": ["context-only"], "confirmed_context": ["context-only"], "historical-context": ["context-only", "historical"],
    "confirmed_view_mismatch": ["view-mismatch"], "street-id-unresolved": ["subject-unresolved"], "shaft-id-unresolved": ["subject-unresolved"],
    "motion-blurred": ["motion-blurred"], "event-lighting": ["event-lighting"], "lighting-program-unresolved": ["lighting-unresolved"],
    "app-shell-only": ["image-unverified"],
    # 6b audit vocabulary (inherited-photo-subject-audit-*)
    "confirmed-context": ["context-only"], "historical-depiction": ["context-only", "historical"],
    "misidentified": ["subject-mismatch"], "unverified": ["subject-unresolved"], "text-only": ["not-a-photo"],
}
KIND_FLAGS = {"ortho-tile": ["not-a-photo"], "postcard-back": ["not-a-photo"], "ortho-crop": ["site-only"], "site-photo": ["site-only"],
              "historical-print": ["historical"], "mapillary-app": ["image-unverified"]}
WEAK = {"site-only", "context-only", "view-mismatch", "subject-unresolved", "motion-blurred", "event-lighting",
        "lighting-unresolved", "image-unverified", "historical"}
VIEWS = ("day", "night", "street", "aerial", "construction", "historical", "unclassified")
GROUND_VIEWS = ("day", "street", "unclassified", "historical")
DAY_VIEWS = {"front", "side", "corner", "detail"}


class Counts:
    def __init__(self) -> None:
        self.county_rows = 0
        self.county_urls = 0
        self.county_levels = 0
        self.unknown_ids: set[str] = set()


C = Counts()


def load(src: Source, local: Path | None) -> list[dict[str, str]]:
    """Read one CSV and apply the county rule: drop rows that cite a county source in a data field, strip county URLs from citation fields."""
    rows = read_csv(src, local)
    clean = []
    for r in rows:
        r = {k: (v or "").strip() for k, v in r.items()}
        data_hit = any(is_county(v) for k, v in r.items() if not URL_FIELD.search(k))
        if data_hit:
            _, dropped = reject_county([r])
            C.county_rows += len(dropped)
            continue
        for k, v in list(r.items()):
            if is_county(v):
                parts = [p for p in re.split(r"\s*\|\s*|\s+", v) if p]
                keep = [p for p in parts if not is_county(p)]
                C.county_urls += len(parts) - len(keep)
                r[k] = "|".join(keep) if "|" in v or len(keep) != 1 else keep[0]
                r["_county_parts_" + k] = "|".join(p for p in parts if is_county(p))
        clean.append(r)
    return clean


def num(v: str) -> float | None:
    m = re.search(r"-?\d+(?:\.\d+)?", v or "")
    return float(m.group()) if m else None


def intval(v: str) -> int | None:
    n = num(v)
    return int(n) if n is not None else None


def hexval(v: str) -> str | None:
    v = (v or "").strip()
    return v.upper() if HEX.match(v) else None


def hexlist(v: str) -> list[str]:
    return [h.upper() for h in re.findall(r"#[0-9A-Fa-f]{6}", v or "")]


def short(v: str, n: int = 240) -> str:
    v = re.sub(r"\s+", " ", v or "").strip()
    return v if len(v) <= n else v[: n - 1].rstrip() + "…"


def norm_license(v: str) -> str:
    v = (v or "").strip()
    if re.match(r"(US )?public domain", v, re.I):
        return "PD"
    if v.upper() == "CC0":
        return "CC0-1.0"
    m = re.match(r"CC (BY(?:-SA)?) (\d\.\d)", v)
    return f"CC-{m.group(1)}-{m.group(2)}" if m else v


def photo_id(url: str) -> str:
    return "p-" + hashlib.sha1(url.encode()).hexdigest()[:10]


def title_of(url: str) -> str:
    m = re.search(r"/wiki/File:([^?#]+)", url)
    return unquote(m.group(1)).replace("_", " ") if m else ""


def year_of(v: str) -> int | None:
    m = re.search(r"(19|20)\d\d", v or "")
    return int(m.group()) if m else None


def landmark_keys(out_dir: Path) -> set[str]:
    p = out_dir / "landmarks.json"
    return {i["key"] for i in json.loads(p.read_text())["items"]} if p.exists() else set()


# ---------------------------------------------------------------- photos
# (file, column names, view hint). Rows that carry no open licence stay in the register as references; `usable` rules apply as before.
SIXB_PHOTOS = [
    ("photos/additional-downtown-ground-views.csv", dict(url="photo_url", artist="credit", licence="licence", licence_url="licence_url", date="capture_date_or_bound", side="face_or_camera_side"), "street"),
    ("photos/south-beach-ground-view-additions.csv", dict(url="photo_url", artist="artist", licence="licence", licence_url="licence_url", date="capture_date_local", side="visible_face"), "street"),
    ("photos/lifeguard-stand-photo-additions.csv", dict(url="source_url", artist="credit", licence="licence", licence_url="license_url", date="capture_date", side="visible_faces"), "street"),
    ("photos/lifeguard-8th-reference-views.csv", dict(url="photo_url", artist="credit", licence="licence", licence_url="licence_url", date="capture_date_or_bound", side="state"), "street"),
    ("photos/freedom-tower-current-evening.csv", dict(url="photo_url", artist="credit", licence="licence", date="capture_date", side="faces_visible"), "night"),
    ("photos/miami-tower-current-evening.csv", dict(url="source_url", artist="credit", licence="licence", date="capture_date", side="visible_sides"), "night"),
    ("photos/ordinary-mainland-night-sources.csv", dict(url="photo_url", artist="credit", licence="licence", licence_url="licence_url", date="capture_date", side="faces_visible"), "night"),
    ("photos/south-beach-night-looks.csv", dict(url="photo_url", artist="credit", licence="licence", licence_url="licence_url", date="capture_date", side="faces_visible"), "night"),
]


def build_register(T: dict[str, list[dict[str, str]]], known: set[str]):
    entries: dict[tuple[str, str], dict] = {}

    def entry(lm: str, url: str) -> dict:
        e = entries.get((lm, url))
        if e is None:
            e = entries[(lm, url)] = {"id": photo_id(url), "landmark": lm, "url": url, "from": [], "viewHints": []}
        return e

    def merge(e: dict, src: str, **kw) -> None:
        e["from"].append(src)
        for k, v in kw.items():
            if v not in (None, "") and not e.get(k):
                e[k] = v

    def lic(r): return norm_license(r.get("licence") or r.get("license"))

    for r in T["photos/photo-attribution.csv"]:
        e = entry(r["landmark_id"], r["photo_url"])
        merge(e, "attribution", author=r["artist"], authorUrl=r["artist_url"], license=lic(r), licenseUrl=r["licence_url"],
              year=year_of(r["year_taken"]), kind=r["kind"], identity=r["identity_status"], family=r["source_family"],
              codexHttp=r["verified_http"], attribution=r["attribution_text"])
    for r in T["photos/landmark-photos-additions.csv"]:
        e = entry(r["landmark_id"], r["photo_url"])
        merge(e, "additions", author=r["artist"], license=lic(r), licenseUrl=r["licence_url"], year=year_of(r["year_taken"]),
              kind=r["kind"], identity=r["identity_status"], codexHttp=r["verified_http"])
        e["viewHints"].append(r["view"])
    for r in T["photos/landmark-street-photo-views.csv"]:
        e = entry(r["landmark_id"], r["photo_url"])
        merge(e, "street-views", author=r["artist"], license=lic(r), licenseUrl=r["licence_url"], year=year_of(r["year_taken"]),
              codexHttp=r["verified_http"], side=short(r["side"], 80))
        e["viewHints"].append("street")
    for key in ("photos/ordinary-night-photo-additions.csv", "photos/hero-night-photo-additions.csv"):
        for r in T[key]:
            e = entry(r["landmark_id"], r["photo_url"])
            merge(e, "night-additions", author=r["artist"], license=lic(r), licenseUrl=r["licence_url"], year=year_of(r["year_taken"]),
                  codexHttp=r["verified_http"])
            e["viewHints"].append("night")
    for r in T["photos/construction-photo-views.csv"]:
        e = entry(r["landmark_id"], r["photo_url"])
        merge(e, "construction-views", author=r["artist"], license=lic(r), licenseUrl=r["licence_url"],
              year=year_of(r.get("year_taken") or r.get("capture_date")),
              codexHttp=r.get("verified_http") or r.get("image_http"), captureDate=r["capture_date"],
              side=short(r.get("side") or r.get("coverage", ""), 80))
        e["viewHints"].append("construction")
    for r in T["photos/downtown-priority-ground-views.csv"]:
        e = entry(r["landmark_id"], r["photo_url"])
        merge(e, "ground-views-6b", author=r["credit"], license=lic(r), licenseUrl=r["licence_url"], year=year_of(r["capture_date"]),
              codexHttp=r["image_http"], captureDate=r["capture_date"], side=short(r["faces_visible"], 80))
        e["viewHints"].append("street")
    for r in T["photos/priority-open-ground-tower-views.csv"]:
        e = entry(r["landmark_id"], r["photo_url"])
        merge(e, "ground-views-6b", author=r["artist"], license=lic(r), licenseUrl=r["licence_url"], year=year_of(r["capture_date_local"]),
              codexHttp=r["image_http"], captureDate=r["capture_date_local"], side=short(r["face"], 80))
        e["viewHints"].append("street")

    # 6b additions: each file names its own columns
    for key, cols, hint in SIXB_PHOTOS:
        for r in T.get(key, []):
            url = r.get(cols["url"]) or ""
            if not url:
                continue
            e = entry(r["landmark_id"], url)
            merge(e, "6b-" + key.split("/")[-1].removesuffix(".csv"), author=r.get(cols["artist"]) if cols.get("artist") else None,
                  license=lic({"licence": r.get(cols["licence"], "")}), licenseUrl=r.get(cols.get("licence_url", "-")),
                  year=year_of(r.get(cols["date"], "")), codexHttp=r.get("image_http") or r.get("link_http"),
                  captureDate=r.get(cols["date"]) or None,
                  side=short(r.get(cols.get("side", "-")) or "", 80) or None)
            e["viewHints"].append(hint)

    # subject audits (by URL; the non-Commons one also names landmarks)
    audit_c = {r["photo_url"]: r for r in T["photos/inherited-commons-subject-audit.csv"]}
    audit_n: dict[tuple[str, str], dict] = {}
    for r in T["photos/inherited-non-commons-subject-audit.csv"]:
        for lm in re.split(r"[|;, ]+", r["landmark_ids"]):
            if lm:
                audit_n[(lm, r["photo_url"])] = r
    years = {(r["landmark_id"], r["photo_url"]): r for r in T["photos/capture-year-verification.csv"]}
    # 6b re-audit of the 212 inherited rows overrides 5b's (by landmark and URL, then URL)
    for k in ("photos/inherited-photo-subject-audit-001-106.csv", "photos/inherited-photo-subject-audit-107-212.csv"):
        for r in T.get(k, []):
            audit_n[(r["landmark_id"], r["photo_url"])] = {"identity_status": r["identity_status"], "kind": "", "landmark_ids": r["landmark_id"], "photo_url": r["photo_url"]}

    out_rows = []
    for (lm, url), e in sorted(entries.items()):
        a = audit_n.get((lm, url)) or audit_c.get(url)
        identity = (a["identity_status"] if a else e.get("identity")) or "unaudited"
        kind = (a["kind"] if a else e.get("kind")) or ""
        flags = set(STATUS_FLAGS.get(identity, [])) | set(KIND_FLAGS.get(kind, []))
        if not a and not e.get("identity"):
            flags.add("identity-unaudited")
        # view
        hints = [h for h in e.pop("viewHints")]
        if "night" in hints: view = "night"
        elif "construction" in hints: view = "construction"
        elif "aerial" in hints or kind in ("ortho-tile", "ortho-crop") or e.get("family") in ("noaa_ngs", "usda_naip"): view = "aerial"
        elif "street" in hints: view = "street"
        elif "historical" in flags: view = "historical"
        elif any(h in DAY_VIEWS for h in hints): view = "day"
        else: view = "unclassified"
        if "night" in hints:
            flags.discard("identity-unaudited") if e.get("identity") else None
        y = years.get((lm, url))
        year = e.get("year")
        bounds = None
        if y:
            year = year_of(y["capture_year"]) or year
            if y["lower_year"] or y["upper_year"]:
                bounds = [year_of(y["lower_year"]), year_of(y["upper_year"])]
        if year is None and not bounds:
            flags.add("capture-year-unknown")
        if not e.get("license"):
            flags.add("licence-missing")
        hard = bool(flags & HARD)
        weak = bool(flags & WEAK)
        known_lm = lm in known
        if not known_lm:
            C.unknown_ids.add(lm)
        row = {
            "id": e["id"], "landmark": lm, "url": url, "view": view, "kind": kind or None,
            "license": e.get("license") or None, "author": e.get("author") or None, "year": year,
            "quality": {"status": "unverified", "audit": identity, "flags": sorted(flags), "codexHttp": e.get("codexHttp") or None},
            "usable": not hard, "strong": not hard and not weak,
        }
        if bounds: row["yearBounds"] = bounds
        if e.get("captureDate"): row["captureDate"] = e["captureDate"]
        if e.get("side"): row["side"] = e["side"]
        row["_credit"] = {k: e.get(k) for k in ("author", "authorUrl", "license", "licenseUrl", "attribution")}
        out_rows.append(row)
    return out_rows


FALLBACK_FILES = {
    "photos/hero-visual-fallbacks.csv": ("requested_view", None),
    "photos/night-visual-fallbacks.csv": ("requested_view", None),
    "photos/landmark-street-visual-fallbacks.csv": (None, "street"),
    "photos/construction-visual-fallbacks.csv": (None, "construction"),
    "photos/downtown-priority-visual-fallbacks.csv": (None, "street"),
    "photos/priority-open-ground-rendering-fallbacks.csv": (None, "street"),
}
SIXB_EXTRA = [k for k, _, _ in SIXB_PHOTOS] + ["photos/inherited-photo-subject-audit-001-106.csv", "photos/inherited-photo-subject-audit-107-212.csv",
                                              "massing/construction-floor-evidence.csv"]
# 5b tables that 6b's smaller v4 file extends rather than replaces: previous version first, then the new rows
DELTA = ("photos/construction-photo-views.csv", "photos/construction-visual-fallbacks.csv")


def build_fallbacks(T):
    seen: dict[tuple[str, str], dict] = {}
    for key, (viewcol, view) in FALLBACK_FILES.items():
        for r in T[key]:
            v = (r.get(viewcol) if viewcol else None) or view
            if v and "construction" in r.get("reference_type", "") and not viewcol:
                v = "construction"
            if v and re.search(r"construction", r.get("reference_type", "")):
                v = "construction"
            image = r.get("visual_url") or r.get("image_url") or ""
            ref = image or r.get("source_url", "")
            if not ref:
                continue
            k = (r["landmark_id"], ref)
            e = seen.get(k)
            row = {
                "landmark": r["landmark_id"], "view": v or "street", "type": r.get("reference_type") or None,
                "imageUrl": image or None, "sourceUrl": r.get("source_url") or None, "linkOnly": True,
                "licenseNote": short(r.get("licence_note") or r.get("license_note") or "No open licence documented: reference only, never shipped.", 100),
                "codexHttp": r.get("verified_http") or r.get("image_http") or None,
                "quality": "unverified",
            }
            if e is None:
                seen[k] = row
    return [seen[k] for k in sorted(seen)]


def photos_part(T, known, generated, inputs):
    rows = build_register(T, known)
    fallbacks = build_fallbacks(T)
    street_cov = {r["landmark_id"]: r for r in T["photos/landmark-street-coverage.csv"]}
    prio_cov = {r["landmark_id"]: r for r in T["photos/priority-open-ground-coverage.csv"]}
    nights = {r["landmark_id"] for r in T["appearance/night-look-additions.csv"]} | {r["landmark_id"] for r in T["appearance/hero-night-looks.csv"]}
    stages = {r["landmark_id"] for r in T["massing/construction-stage-additions.csv"]}

    by_lm: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_lm[r["landmark"]].append(r)
    fb_by: dict[str, list[dict]] = defaultdict(list)
    for f in fallbacks:
        fb_by[f["landmark"]].append(f)

    landmarks = {}
    for lm in sorted(known | set(by_lm) | set(fb_by)):
        photos = by_lm.get(lm, [])
        counts = {v: 0 for v in VIEWS}
        for p in photos:
            if p["strong"]:
                counts[p["view"]] += 1
        fbs = fb_by.get(lm, [])
        fb_views = Counter(f["view"] for f in fbs)
        ground = sum(counts[v] for v in GROUND_VIEWS)
        needs = []
        if ground < 2: needs.append("ground")
        if counts["night"] == 0: needs.append("night")
        if lm in stages and counts["construction"] == 0: needs.append("construction")
        cov = {
            "views": counts, "strong": sum(counts.values()), "weak": sum(1 for p in photos if p["usable"] and not p["strong"]),
            "unusable": sum(1 for p in photos if not p["usable"]), "groundPhotos": ground,
            "fallbackRefs": dict(sorted(fb_views.items())), "needs": needs,
            "needsFallback": bool(needs) and not (not (set(needs) - {"night", "construction"}) and False),
            "fallbackCovers": sorted(n for n in needs if (n == "ground" and any(f["view"] in ("street", "day") for f in fbs))
                                     or (n in ("night", "construction") and fb_views.get(n))),
        }
        # needsFallback: something is missing (see needs) that no link-only fallback reference covers yet
        cov["needsFallback"] = bool(set(needs) - set(cov["fallbackCovers"]))
        if lm in street_cov:
            s = street_cov[lm]
            cov["codexStreet"] = {"scope": s["scope"], "openGroundViews": intval(s["open_ground_views"]),
                                  "referenceLinks": intval(s["published_reference_links"]), "angle": s["angle_status"]}
        if lm in prio_cov:
            cov["codexPriority"] = {"openGroundAdded": intval(prio_cov[lm]["open_ground_views_added"]),
                                    "renderingsVerified": intval(prio_cov[lm]["link_only_renderings_verified"]),
                                    "status": short(prio_cov[lm]["status"], 200)}
        cov["hasNightLook"] = lm in nights
        landmarks[lm] = {"known": lm in known, "coverage": cov,
                         "photos": [{k: v for k, v in p.items() if not k.startswith("_") and k != "landmark"} for p in photos],
                         "fallbacks": [{k: v for k, v in f.items() if k != "landmark"} for f in fbs]}
    reg = {"meta": {"generated": generated, "referenceOnly": True,
                    "note": "Reference register. No image bytes ship. Every row is quality.status 'unverified': Codex's HTTP/visual checks are recorded "
                            "(codexHttp, audit), but this repo could not re-check the URLs. Hard flags (not-a-photo, subject-mismatch) set usable=false; "
                            "weak flags set strong=false. Views: " + ", ".join(VIEWS) + ". 'unclassified' = inherited rows with no view label (probably ground day).",
                    "inputs": inputs},
           "landmarks": landmarks}
    return reg, rows, fallbacks


def credits_part(rows, T, generated):
    credits = {}
    for r in rows:
        if not r["usable"] or not r["license"]:
            continue
        c = r.pop("_credit", None) or {}
        credits[r["id"]] = {
            "author": c.get("author") or r["author"], "authorUrl": c.get("authorUrl") or None, "license": r["license"],
            "licenseUrl": c.get("licenseUrl") or None, "source": r["url"], "title": title_of(r["url"]) or None,
            "attributionRequired": r["license"].startswith("CC-BY"), "landmarks": [],
        }
    for r in rows:
        if r["id"] in credits and r["landmark"] not in credits[r["id"]]["landmarks"]:
            credits[r["id"]]["landmarks"].append(r["landmark"])
    for c in credits.values():
        c["landmarks"].sort()
    for r in T["transit/transit-stations-additions.csv"]:
        if r["photo_url"] and r["licence"]:
            pid = "t" + photo_id(r["photo_url"])
            credits[pid] = {"author": r["artist"] or None, "authorUrl": None, "license": norm_license(r["licence"]), "licenseUrl": None,
                            "source": r["photo_url"], "title": title_of(r["photo_url"]) or None,
                            "attributionRequired": norm_license(r["licence"]).startswith("CC-BY"), "landmarks": [], "station": r["station_name"]}
    return {"meta": {"generated": generated, "note": "Author, licence and source per photo id used by photo-register.json / transit.json. Attribution is required for CC-BY*."},
            "credits": credits}


# ---------------------------------------------------------------- appearance
def night_looks(T, known):
    out = {}
    for hero, key in ((False, "appearance/night-look-additions.csv"), (True, "appearance/hero-night-looks.csv")):
        for r in T[key]:
            lm = r["landmark_id"]
            pat = r["crown_light_pattern"] or None
            out[lm] = {
                "hero": hero, "crownHex": hexval(r["crown_light_colour_hex"]), "crownPattern": pat, "facade": short(r["facade_lighting"], 300) or None,
                "neonHex": hexval(r["neon_sign_colour_hex"]), "basis": r["basis"] or None, "confidence": r["confidence"] or None,
                "photoUrl": r["photo_url"] or None, "notes": short(r["notes"], 200) or None,
                "empty": not (hexval(r["crown_light_colour_hex"]) or hexval(r["neon_sign_colour_hex"]) or r["facade_lighting"]),
            }
            if hero and not out[lm]["photoUrl"]:
                out[lm]["photoUrl"] = None
                out[lm]["needsFallbackRef"] = True
    return out


def lifeguards(T):
    out = {}
    for r in T["appearance/lifeguard-colour-additions.csv"]:
        v = {}
        if r["variant_display_date"] or r["variant_wall_hexes"]:
            v = {"displayDate": r["variant_display_date"] or None, "wallHexes": hexlist(r["variant_wall_hexes"]), "stairHex": hexval(r["variant_stair_hex"]),
                 "notes": short(r["variant_notes"], 200) or None, "sourceUrl": r["variant_source_url"] or None}
        out[r["landmark_id"]] = {
            "wallHex": hexval(r["wall_hex"]), "wallSecondaryHexes": hexlist(r["wall_secondary_hexes"]), "trimHex": hexval(r["trim_hex"]),
            "roofHex": hexval(r["roof_visible_hex"]), "stairHex": hexval(r["stair_stringer_hex"]),
            "wall": short(r["wall_description"], 160), "trim": short(r["trim_description"], 160), "stair": short(r["ramp_or_stair"], 160),
            "baseSkid": short(r["base_skid"], 60), "confidence": r["confidence"] or None, "basis": r["basis"],
            "captureDate": r["capture_date"] or None, "photoUrl": r["photo_url"] or None, "sourceUrl": r["source_url"] or None,
            # the 2023 NOAA aerial sample is image reflectance, NOT paint: never use it for the material
            "aerialRoofReflectanceHex": hexval(r["prior_aerial_rgb_hex"]),
            "variant": v or None, "notes": short(r["notes"], 240) or None,
            "paintIsGroundSampled": bool(hexval(r["wall_hex"])),
        }
    return out


PLAN_RULES = (("stacked", "stacked-boxes"), ("volumes", "stacked-boxes"), ("tulip", "tapered"), ("flare", "tapered"), ("curv", "curved-slab"),
              ("bowed", "curved-slab"), ("rounded", "rounded-rect"))


def shafts(T):
    out = {}
    for r in T["massing/shaft-shape-additions.csv"]:
        plan = r["plan_shape"].lower()
        fb = next((v for k, v in PLAN_RULES if k in plan), "rectilinear")
        lv = r["levels_supported"]
        verified = not re.match(r"\s*unverified", lv, re.I) and bool(re.search(r"\d", lv))
        levels = sorted({int(n) for n in re.findall(r"(?<![\d.])\d{1,3}(?![\d.])", re.sub(r"(?i)(south|north|tower|cube)\s*\d+", "", lv))} if verified else [])
        out[r["landmark_id"]] = {
            "planShape": short(r["plan_shape"], 160), "setbacks": short(r["setbacks"], 280), "crownForm": short(r["crown_form"], 160),
            "publishedHeightM": num(r["published_height_m"]), "publishedFloors": intval(r["published_floors"]),
            "setbackLevels": levels, "levelsVerified": verified, "levelsText": short(lv, 160), "faces": short(r["faces_supported"], 200),
            "basis": r["basis"], "confidence": r["confidence"] or None,
            "fallback": {"plan": fb, "crown": "flat", "useWhen": "setback levels or faces unverified"},
            "sourceUrls": sorted({u for u in r["source_url"].split("|") if u}),
        }
    return out


def tri(v: str) -> bool | None:
    v = v.strip().lower()
    return True if v == "yes" else False if v == "no" else None


def stages(T):
    out = {}
    for r in T["massing/construction-stage-additions.csv"]:
        rng = [int(n) for n in re.findall(r"\d+", r["cladding_floor_range"])]
        framed = intval(r["highest_framed_floor"])
        top = tri(r["topped_out"])
        out[r["landmark_id"]] = {
            "evidenceDate": r["evidence_date"], "framedFloor": framed, "toppedOut": top, "cranes": intval(r["cranes_count"]),
            "craneTypes": short(r["crane_types"], 120) or None, "cladTopFloor": intval(r["cladding_top_floor"]),
            "cladFloorRange": rng[:2] if len(rng) >= 2 else None, "crownBuilt": tri(r["crown_built"]),
            "status": "topped-out" if top else "rising" if framed or top is False else "unknown",
            "basis": r["basis"], "confidence": r["confidence"] or None, "openPhotos": intval(r["open_construction_photo_count"]) or 0,
            "sourceUrl": r["source_url"] or None, "notes": short(r["notes"], 220) or None,
        }
    return out


def downtown6th(T):
    rows = T["massing/downtown-6th-height-verification.csv"]
    d6 = [r for r in rows if r["landmark_id"] == "downtown-6th"]
    ft = {r["height_published_ft"] for r in d6 if r["reported_basis"].startswith("CVU")}
    dup = sorted({r["landmark_id"] for r in rows if r["landmark_id"] != "downtown-6th" and r["height_published_ft"] in ft and r["height_published_ft"]})
    cvu = next((r for r in d6 if r["reported_basis"].startswith("CVU")), None)
    return {
        "landmark": "downtown-6th",
        "publishedHeightM": num(cvu["height_published_m"]) if cvu else None, "publishedHeightFt": num(cvu["height_published_ft"]) if cvu else None,
        "floors": {r["reported_basis"]: intval(r["reported_floors"]) for r in d6 if r["reported_floors"]},
        "duplicatesHeightOf": dup, "verified": False,
        "flag": ("height equals the " + "/".join(dup) + " value in the CVU record (same 574 ft / 175 m): treat as unverified, do not use it as an independent measurement"
                 if dup else None),
        "note": "Floor counts conflict (CVU 54, developer top-out 60, marketing 58). Datum differs per source.",
        "sourceUrls": sorted({r["source_url"] for r in d6 if r["source_url"]}),
    }


# ---------------------------------------------------------------- transit
def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def transit(T, generated, inputs, older_levels):
    ver = {r["station_name"]: r for r in T["transit/brickell-station-order-verification.csv"]}
    stations = []
    for r in T["transit/transit-stations-additions.csv"]:
        name = r["station_name"]
        line = "metrorail" if "Metrorail" in name else "metromover"
        # a county citation only for the operator map or a service page is fine to strip; a county document that gave the value is not
        county_level = any(not re.search(r"metromover-map\.pdf|\.page$|release\.page", p) for p in r.get("_county_parts_level_source_url", "").split("|") if p)
        level = num(r["level"])
        rng = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", r["level_range_m"])]
        note = None
        if county_level:
            # the level came from a county procurement/agenda document: do not ship it; fall back to the 4b photo estimate, else null
            C.county_levels += 1
            level = older_levels.get(name)
            rng = []
            note = "level blanked (its basis is not shippable); use the line default"
        stations.append({
            "id": slug(name), "name": name, "line": line, "x": num(r["x_m"]), "z": num(r["z_m"]),
            "levelM": level, "levelRangeM": rng[:2] if len(rng) >= 2 else None, "levelConfidence": r["level_confidence"] or None,
            "levelNote": note, "canopy": short(r["canopy_shape"], 120), "colours": hexlist(r["main_colours_hex"]),
            "photoUrl": r["photo_url"] or None, "photoLicense": norm_license(r["licence"]) or None, "photoAuthor": r["artist"] or None,
            "basis": r["basis"], "confidence": r["confidence"] or None,
            "sourceUrls": sorted({u for u in r["source_url"].split("|") if u}),
        })
    # order: increasing local z is south, so order 1 = southernmost
    stations.sort(key=lambda s: (-(s["z"] or 0), s["id"]))
    mism = []
    for i, s in enumerate(stations, 1):
        s["order"] = i
        v = ver.get(s["name"])
        if v:
            s["southToNorthRank"] = intval(v["south_to_north_rank"])
            s["southOfTenthM"] = num(v["south_of_tenth_m"])
            s["orderVerified"] = True
    verified = sorted((s for s in stations if s.get("orderVerified")), key=lambda s: s["southToNorthRank"])
    for a, b in zip(verified, verified[1:]):
        if a["order"] > b["order"]:
            mism.append(a["id"])
    levels = defaultdict(list)
    for s in stations:
        if s["levelM"] is not None:
            levels[s["line"]].append(s["levelM"])
    return {"meta": {"generated": generated, "frame": "packet-local metres (x east, z south; same frame as landmark sites)", "inputs": inputs,
                     "orderNote": "order 1 = southernmost (largest z). Brickell segment (4 stations) verified by NAD83 UTM northing offsets.",
                     "orderMismatches": mism, "levelsBlanked": C.county_levels},
            "defaults": {"levelM": {k: round(statistics.median(v), 2) for k, v in sorted(levels.items())},
                         "note": "median of the non-county platform-height estimates; use when levelM is null"},
            "stations": stations}


# ---------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--local", type=Path, help="read the CSVs from a local checkout of the codex branch instead of git")
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    a = ap.parse_args()
    R = {k: s for k, s in resolve("b").items() if s.handoff in LANE_FOLDERS and k.endswith(".csv")}
    needed = ["appearance/hero-night-looks.csv", "appearance/lifeguard-colour-additions.csv", "appearance/night-look-additions.csv",
              "massing/construction-stage-additions.csv", "massing/downtown-6th-height-verification.csv", "massing/shaft-shape-additions.csv",
              "photos/capture-year-verification.csv", "photos/construction-photo-views.csv", *FALLBACK_FILES,
              "photos/downtown-priority-ground-views.csv", "photos/hero-night-photo-additions.csv", "photos/inherited-commons-subject-audit.csv",
              "photos/inherited-non-commons-subject-audit.csv", "photos/landmark-photos-additions.csv", "photos/landmark-street-coverage.csv",
              "photos/landmark-street-photo-views.csv", "photos/ordinary-night-photo-additions.csv", "photos/photo-attribution.csv",
              "photos/priority-open-ground-coverage.csv", "photos/priority-open-ground-tower-views.csv",
              "transit/brickell-station-order-verification.csv", "transit/transit-stations-additions.csv"]
    missing = [n for n in needed if n not in R]
    if missing:
        sys.exit(f"missing Codex files: {missing}")
    T = {n: load(R[n], a.local) for n in needed}
    for n in SIXB_EXTRA:
        if n in R:
            T[n] = load(R[n], a.local)
            needed.append(n)
    from codex_sources import LANES as _L, _ref as _r, HANDOFF_ROOT as _H, _VER as _V, Source as _S  # noqa: E402
    import subprocess as _sp
    for n in DELTA:   # previous handoff's rows first (one drop back), new rows after
        prev = [p for p in _sp.run(["git", "ls-tree", "-r", "--name-only", _r(_L["b"][0]), "--", _H], cwd=ROOT, capture_output=True, text=True).stdout.splitlines()
                if p.split("/")[-1].startswith(n.split("/")[-1].removesuffix(".csv")) and "/handoff-5b/" in p and n.split("/")[0] in p]
        for p in prev:
            old = load(_S(n, _r(_L["b"][0]), p, "handoff-5b", 1), a.local)
            seen = {(x["landmark_id"], x.get("photo_url") or x.get("source_url")) for x in T[n]}
            T[n] = [x for x in old if (x["landmark_id"], x.get("photo_url") or x.get("source_url")) not in seen] + T[n]
    inputs = {n: f"{R[n].handoff} v{R[n].version}" for n in sorted(needed)}
    generated = max((r.get("verified_date") or r.get("checked_on") or r.get("level_verified_date") or "" for rows in T.values() for r in rows), default="")
    known = landmark_keys(a.out)

    # 4b photo-only level estimates for stations whose 5b level came from a county document
    older = {}
    from codex_sources import LANES, _ref, HANDOFF_ROOT  # noqa: E402
    import subprocess
    try:
        txt = subprocess.run(["git", "show", f"{_ref(LANES['b'][0])}:{HANDOFF_ROOT}/handoff-4b/transit/transit-stations-additions.csv"],
                             cwd=ROOT, check=True, capture_output=True).stdout.decode("utf-8-sig")
        import csv, io
        for r in csv.DictReader(io.StringIO(txt)):
            lv = num(r.get("level", ""))
            if lv is not None and not is_county(r.get("level_source_url", "")):
                older[r["station_name"]] = lv
    except Exception:
        older = {}

    reg, rows, fallbacks = photos_part(T, known, generated, inputs)
    credits = credits_part(rows, T, generated)
    nl = night_looks(T, known)
    appearance = {
        "meta": {"generated": generated, "inputs": inputs,
                 "note": "Appearance research (estimates, see basis/confidence). Join to landmarks.json by key. nightLooks entries with empty=true have no usable "
                         "colour (hero rows still waiting on an open photo): use the register's night fallback references."},
        "nightLooks": dict(sorted(nl.items())),
        "constructionFloorEvidence": sorted(
            ({"landmark": r["landmark_id"], "captured": r["capture_date"], "dateBasis": r["capture_date_basis"],
              "highestFramedFloor": intval(r["highest_framed_floor"]), "claddingTopFloor": intval(r["cladding_top_floor"]),
              "claddingRange": r["cladding_floor_range"] or None, "claddingStatus": r["cladding_status"] or None,
              "framedObservation": short(r["framed_observation"], 200) or None, "claddingObservation": short(r["cladding_observation"], 200) or None,
              "source": r["source_url"]} for r in T.get("massing/construction-floor-evidence.csv", [])), key=lambda x: x["landmark"]),
        "lifeguards": lifeguards(T), "shafts": shafts(T), "constructionStages": stages(T), "downtown6th": downtown6th(T),
        "coverage": {
            "nightLooksMissing": sorted(known - set(nl)), "nightLooksEmpty": sorted(k for k, v in nl.items() if v["empty"]),
            "shaftsMissingForStageSites": sorted(set(stages(T)) - set(shafts(T))),
            "lifeguardGroundPaint": sorted(k for k, v in lifeguards(T).items() if v["paintIsGroundSampled"]),
        },
    }
    tr = transit(T, generated, {k: v for k, v in inputs.items() if k.startswith("transit/")}, older)

    # county guard on everything written
    outs = {"appearance.json": appearance, "transit.json": tr, "photo-register.json": reg, "photo-credits.json": credits}
    a.out.mkdir(parents=True, exist_ok=True)
    for name, obj in outs.items():
        obj["meta"]["frame"] = FRAME        # every data file says its frame (#1644); positions here are packet-local
        txt = json.dumps(obj, indent=1, sort_keys=True, ensure_ascii=False) + "\n"
        if is_county(txt):
            sys.exit(f"county marker found in {name}: refusing to write")
        (a.out / name).write_text(txt)
        print(f"{name}: {len(txt) / 1024:.0f} KB")

    pc = Counter()
    for r in rows:
        pc["rows"] += 1
        pc["usable"] += r["usable"]
        pc["strong"] += r["strong"]
        pc["flaggedWeak"] += r["usable"] and not r["strong"]
        pc["unusable"] += not r["usable"]
    cov = reg["landmarks"]
    kn = [v for v in cov.values() if v["known"]]
    print(json.dumps({
        "photos": dict(pc), "distinctUrls": len({r["url"] for r in rows}), "fallbackRefs": len(fallbacks),
        "knownLandmarks": len(kn), "lackingStrongGround(<2)": sum(1 for v in kn if "ground" in v["coverage"]["needs"]),
        "zeroPhotos": sum(1 for v in kn if not v["photos"]), "needsFallback": sum(v["coverage"]["needsFallback"] for v in kn),
        "noNightPhoto": sum(1 for v in kn if "night" in v["coverage"]["needs"]),
        "nightLooks": len(nl), "nightLooksMissing": len(appearance["coverage"]["nightLooksMissing"]),
        "unknownIds": sorted(C.unknown_ids), "countyRowsRejected": C.county_rows, "countyUrlsStripped": C.county_urls,
        "levelsBlanked": C.county_levels, "orderMismatches": tr["meta"]["orderMismatches"], "credits": len(credits["credits"]),
    }, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
