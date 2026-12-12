"""Codex lane C ingest: water, ground, crossings and PortMiami research -> assets/miami/water/ (#1343, #1344, #1347).

    python3 tools/miami/py/codex_water.py            # read the drops from git (codex_sources.LANES['c'])
    python3 tools/miami/py/codex_water.py --local D  # read an extracted copy of the branch (D/docs/miami-recreation/...)

Re-runnable: every input is "the newest file for a logical name" from `codex_sources.resolve('c')`, so a new drop
(6c updates, 7c...) only needs a re-run. Output is deterministic (sorted keys, fixed rounding, one `generated` field per
file naming the Codex commit it was built from).

Writes (all coordinates are packet-local metres: x east, z south from Ocean Drive & 5th; world = local + (4500, 4100);
heights metres NAVD88 unless a field says otherwise):
  bathymetry.bin / .json   Int16 LE centimetres NAVD88, 10 m cells, row-major north->south, west->east (#1344)
  seawalls.json            crest register: 5c reaches with the 6c v4 cap traces applied, cap widths, face material,
                           railing sites, Brickell Key controls, coverage (#1343)
  beach.json               South Beach profiles (2 m stations), beach lines, kerb offsets, FDEP check stats (#1338/#1341)
  grade-breaks.json        4c candidate lines after the 5c review + the 5c LiDAR lines (#1343)
  bridges.json             marine clearances, soffits, lanes per carriageway (#1339/#1449)
  marinas.json             marinas with positions, slips, beds; X44 approach samples
  port.json                PortMiami features, cargo yard groups, cranes, typical ships, Terminal G stage (#1347)
  sources.json             source families with licences (credits #1558) and county rejections per input
and a marker-bounded block under "Phase notes" in docs/miami/approximations.md (build.py keeps that section).

County rule (docs/MIAMI-ISLAND.md section 5): every property and source column goes through `codex_sources.is_county`.
A county URL field is dropped with the values it alone backs; a row whose primary basis is county is dropped. Counts per
input file are in sources.json. One exception, kept explicit: `fdotmiamidade.com` is FDOT District Six (a state agency),
whose host name happens to contain "miamidade"; it is treated as FDOT, and its URLs are never written out.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import struct
import subprocess
import sys
import zlib
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

import numpy as np

import codex_sources as cs
from frame import DOCS, FRAME, MIAMI_ORIGIN, ORIGIN_E, ORIGIN_N, OUT, ROOT

OUT_DIR = OUT / "water"
FDOT_HOST = re.compile(r"https?://(www\.)?fdotmiamidade\.com\S*", re.IGNORECASE)
MHW_NAVD88 = 0.047        # Virginia Key 8723214, REPORT 4c
MLLW_NAVD88 = -0.614
MSL_NAVD88 = -0.272
I16_NODATA = -32768


# ---------------------------------------------------------------------------------------------- county screening

def county(v) -> bool:
    """is_county on any value (lists/dicts as JSON), with FDOT District Six's host name taken out first."""
    if v is None or v == "":
        return False
    s = v if isinstance(v, str) else json.dumps(v)
    return cs.is_county(FDOT_HOST.sub("", s))


class Screen:
    """Per-input-file county bookkeeping: dropped rows, dropped fields and dropped values."""

    def __init__(self):
        self.stats: dict[str, Counter] = defaultdict(Counter)

    def row(self, fname: str, row: dict, primary: list[str], backs: dict[str, list[str]] | None = None) -> dict | None:
        """Clean one row/properties dict. `primary`: fields whose county value means the row has no clean basis.
        `backs`: url field -> value fields it alone supports (default: fields sharing its stem)."""
        st = self.stats[fname]
        st["rows_in"] += 1
        if any(county(row.get(p)) for p in primary):
            # the primary basis is county: is any other non-url basis left? (values only, never urls)
            st["rows_dropped"] += 1
            return None
        out = dict(row)
        for k, v in row.items():
            if not county(v):
                continue
            out.pop(k, None)
            st["fields_dropped"] += 1
            deps = (backs or {}).get(k)
            if deps is None:
                stem = re.sub(r"(_source)?_urls?$", "", k)
                deps = [f for f in row if f != k and stem and f.startswith(stem) and not f.endswith("_url")
                        and stem not in ("", "source")]
            for d in deps:
                if out.pop(d, None) not in (None, ""):
                    st["values_dropped"] += 1
        st["rows_out"] += 1
        return out

    def drop_rows(self, fname: str, n: int):
        self.stats[fname]["rows_in"] += n
        self.stats[fname]["rows_dropped"] += n


# ---------------------------------------------------------------------------------------------- small helpers

def num(v, nd=3):
    if v is None or v == "":
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if math.isnan(f):
        return None
    r = round(f, nd)
    return int(r) if nd == 0 else r


def intval(v):
    f = num(v, 0)
    return None if f is None else int(f)


def text(v):
    return None if v is None or v == "" else str(v)


def pts(coords, nd=2):
    return [[round(float(x), nd), round(float(z), nd)] for x, z, *_ in coords]


def compact(d: dict) -> dict:
    """Drop None values so the tables stay small; absent means unknown/open."""
    return {k: v for k, v in d.items() if v is not None and v != [] and v != {}}


def polyline_length(p) -> float:
    return sum(math.dist(p[i], p[i + 1]) for i in range(len(p) - 1))


def cut(p, s0: float, s1: float):
    """Sub-polyline of p between arc lengths s0 and s1."""
    out, acc = [], 0.0
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        L = math.dist(a, b)
        if L == 0:
            continue
        t0, t1 = (s0 - acc) / L, (s1 - acc) / L
        if t1 >= 0 and t0 <= 1:
            for t in (max(t0, 0.0), min(t1, 1.0)):
                q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
                if not out or math.dist(out[-1], q) > 1e-6:
                    out.append(q)
        acc += L
    return out


def older(src: cs.Source, handoff: str, v: int) -> cs.Source:
    """The same logical file in an earlier drop (for additive drops that only list changes)."""
    d, f = src.logical.rsplit("/", 1)
    stem, ext = f.rsplit(".", 1)
    name = f"{stem}-v{v}.{ext}" if v > 1 else f
    return cs.Source(src.logical, src.ref, f"{cs.HANDOFF_ROOT}/{handoff}/{d}/{name}", handoff, v)


def write_json(name: str, obj) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / name
    # Every water table is packet-local metres and says so (`"frame": "packet-local"`, #1644). bathymetry.json is a
    # shipped table source (the data hash and the table header cover its bytes): it keeps its layout.
    if name != "bathymetry.json":
        obj = {**obj, "frame": FRAME}
    path.write_text(json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n")
    return path


# ---------------------------------------------------------------------------------------------- GeoTIFF (no GDAL)

_TYPES = {1: "B", 2: "s", 3: "H", 4: "I", 6: "b", 8: "h", 9: "i", 11: "f", 12: "d", 16: "Q"}
_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 6: 1, 8: 2, 9: 4, 11: 4, 12: 8, 16: 8}


def read_geotiff(data: bytes) -> tuple[np.ndarray, dict]:
    """Single-band classic TIFF reader: strips or tiles, none/deflate, predictor 1/2/3, uint/int/float."""
    bo = {b"II": "<", b"MM": ">"}[data[:2]]
    if struct.unpack(bo + "H", data[2:4])[0] != 42:
        raise ValueError("BigTIFF not supported")
    off = struct.unpack(bo + "I", data[4:8])[0]
    n = struct.unpack(bo + "H", data[off:off + 2])[0]
    tags = {}
    for i in range(n):
        e = off + 2 + 12 * i
        tag, typ, cnt = struct.unpack(bo + "HHI", data[e:e + 8])
        size = _SIZES[typ] * cnt
        raw = data[e + 8:e + 8 + size] if size <= 4 else data[struct.unpack(bo + "I", data[e + 8:e + 12])[0]:][:size]
        if typ == 2:
            tags[tag] = raw.rstrip(b"\0").decode("latin-1")
        else:
            v = struct.unpack(bo + _TYPES[typ] * cnt, raw)
            tags[tag] = v if cnt > 1 else v[0]
    W, H = tags[256], tags[257]
    bits = tags[258] if isinstance(tags[258], int) else tags[258][0]
    fmt = tags.get(339, 1)
    fmt = fmt if isinstance(fmt, int) else fmt[0]
    comp, pred = tags.get(259, 1), tags.get(317, 1)
    if tags.get(277, 1) != 1:
        raise ValueError("single band only")
    dt = np.dtype({1: "u", 2: "i", 3: "f"}[fmt] + str(bits // 8)).newbyteorder(bo)
    tiled = 322 in tags
    if tiled:
        tw, th = tags[322], tags[323]
        offs, cnts = tags[324], tags[325]
    else:
        tw, th = W, tags.get(278, H)
        offs, cnts = tags[273], tags[279]
    offs = offs if isinstance(offs, tuple) else (offs,)
    cnts = cnts if isinstance(cnts, tuple) else (cnts,)
    out = np.empty((H, W), dtype=dt.newbyteorder("="))
    across = (W + tw - 1) // tw
    for k, (o, c) in enumerate(zip(offs, cnts)):
        buf = data[o:o + c]
        if comp in (8, 32946):
            buf = zlib.decompress(buf)
        elif comp != 1:
            raise ValueError(f"compression {comp} not supported")
        rows = th if tiled else min(th, H - k * th)
        bps = bits // 8
        if pred == 3:
            b = np.frombuffer(buf, np.uint8)[: rows * tw * bps].reshape(rows, tw * bps)
            b = np.cumsum(b, axis=1, dtype=np.uint8)
            b = b.reshape(rows, bps, tw).transpose(0, 2, 1)  # planes are MSB first
            tile = np.ascontiguousarray(b).view(">" + dt.kind + str(bps)).reshape(rows, tw)
        else:
            tile = np.frombuffer(buf, dt)[: rows * tw].reshape(rows, tw)
            if pred == 2:
                tile = np.cumsum(tile, axis=1, dtype=tile.dtype)
        r0, c0 = ((k // across) * th, (k % across) * tw) if tiled else (k * th, 0)
        r1, c1 = min(r0 + rows, H), min(c0 + tw, W)
        out[r0:r1, c0:c1] = tile[: r1 - r0, : c1 - c0]
    tp = tags.get(33922)
    scale = tags.get(33550)
    meta = {"width": W, "height": H, "origin_e": tp[3], "origin_n": tp[4], "cell_x": scale[0], "cell_y": scale[1],
            "nodata": float(tags[42113]) if 42113 in tags else None}
    return out, meta


# ---------------------------------------------------------------------------------------------- bathymetry (#1344)

def build_bathymetry(S, local, screen, gen):
    src = S["water/bathymetry-10m.tif"]
    raw = src.read_bytes(local)
    grid, m = read_geotiff(raw)
    summary = cs.read_json(S["water/bathymetry-disclosure-summary.json"], local)
    sha = hashlib.sha256(raw).hexdigest()
    if sha != summary["grid_sha256"]:
        raise SystemExit(f"bathymetry grid sha {sha} != disclosure {summary['grid_sha256']}: newer grid, re-check stats")
    valid = grid != m["nodata"]
    # The 5c exceedance masks must equal a plain threshold of the grid (they carry no extra information).
    for key, thr in (("water/bathymetry-water-above-mhw.tif", MHW_NAVD88), ("water/bathymetry-water-above-1m-navd88.tif", 1.0)):
        mask, _ = read_geotiff(S[key].read_bytes(local))
        if not np.array_equal(mask == 1, valid & (grid > thr)) or not np.array_equal(mask == 255, ~valid):
            raise SystemExit(f"{key} disagrees with the grid threshold {thr}")
    rows = np.where(valid.any(axis=1))[0]
    cols = np.where(valid.any(axis=0))[0]
    r0, r1, c0, c1 = int(rows[0]), int(rows[-1]) + 1, int(cols[0]), int(cols[-1]) + 1
    sub, vsub = grid[r0:r1, c0:c1], valid[r0:r1, c0:c1]
    cm = np.where(vsub, np.round(sub.astype(np.float64) * 100.0), I16_NODATA)
    if cm[vsub].min() <= I16_NODATA or cm.max() > 32767:
        raise SystemExit("bathymetry out of Int16 range")
    q = cm.astype("<i2")
    qerr = float(np.abs(q[vsub] / 100.0 - sub[vsub].astype(np.float64)).max())
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "bathymetry.bin").write_bytes(q.tobytes())
    cell = float(m["cell_x"])
    x0 = float(m["origin_e"]) - ORIGIN_E + c0 * cell
    z0 = ORIGIN_N - float(m["origin_n"]) + r0 * cell
    vals = sub[vsub].astype(np.float64)
    hs = summary["holdout_statistics"]
    srcs = cs.read_csv(S["water/bathymetry-sources.csv"], local)
    clean_srcs = [r for r in (screen.row("water/bathymetry-sources.csv", r, ["url", "title"]) for r in srcs) if r]
    header = {
        "generated": gen,
        "format": "Int16 little-endian centimetres NAVD88, row-major: row 0 is the northern edge (smallest z), column 0 the western edge (smallest x)",
        "file": "bathymetry.bin",
        "sha256": hashlib.sha256(q.tobytes()).hexdigest(),
        "cols": int(c1 - c0), "rows": int(r1 - r0), "cellM": cell,
        "originLocal": [round(x0, 3), round(z0, 3)],
        "originWorld": [round(x0 + MIAMI_ORIGIN[0], 3), round(z0 + MIAMI_ORIGIN[1], 3)],
        "originNote": "outer north-west corner of cell (0,0); cell (c,r) centre = origin + ((c+0.5)*cellM, (r+0.5)*cellM)",
        "nodata": I16_NODATA, "nodataMeaning": "land under the NOAA CUSP shoreline mask (cell centre on land)",
        "datum": "NAVD88 (GEOID18) metres x 100; Virginia Key 8723214: MLLW -0.614, MSL -0.272, MHW +0.047 m NAVD88",
        "tidal": {"station": "NOAA CO-OPS 8723214 Virginia Key", "mllwNavd88": MLLW_NAVD88, "mslNavd88": MSL_NAVD88, "mhwNavd88": MHW_NAVD88},
        "quantisation": {"stepM": 0.01, "maxErrorM": round(qerr, 4), "cropped": {"fromCols": m["width"], "fromRows": m["height"], "col0": c0, "row0": r0}},
        "stats": {"waterCells": int(vsub.sum()), "landCells": int((~vsub).sum()), "waterAreaKm2": round(int(vsub.sum()) * cell * cell / 1e6, 3),
                  "minM": round(float(vals.min()), 2), "maxM": round(float(vals.max()), 2), "medianM": round(float(np.median(vals)), 2),
                  "aboveMhwCells": int((vals > MHW_NAVD88).sum()), "above1mCells": int((vals > 1.0).sum())},
        "aboveMhwNote": "Water cells above MHW (1,377) or +1 m (294) keep their source values: nearshore topography or structure returns where the CUSP mask and survey dates differ. Check marina edges and shallow routes locally.",
        "accuracy": {
            "method": "holdout soundings reserved from the grid: one NOAA ENC sounding per 10 m cell, one 2012 USACE Miami River point per 50 m bin; residual = grid cell - observed",
            "all": {"n": hs["all"]["sampled_records"], "biasM": round(hs["all"]["mean_signed_residual_m"], 3),
                    "medianAbsErrorM": round(hs["all"]["median_absolute_residual_m"], 3), "meanAbsErrorM": round(hs["all"]["mean_absolute_residual_m"], 3),
                    "p90AbsErrorM": round(hs["all"]["p90_absolute_residual_m"], 3), "maxAbsErrorM": round(hs["all"]["maximum_absolute_residual_m"], 3),
                    "within0p5m": hs["all"]["absolute_residual_at_most_0_5m"], "over1m": hs["all"]["absolute_residual_above_1m"]},
            "enc": {"n": hs["NOAA ENC"]["sampled_records"], "biasM": round(hs["NOAA ENC"]["mean_signed_residual_m"], 3),
                    "medianAbsErrorM": round(hs["NOAA ENC"]["median_absolute_residual_m"], 3)},
            "usace2012River": {"n": hs["2012 USACE"]["sampled_records"], "biasM": round(hs["2012 USACE"]["mean_signed_residual_m"], 3),
                               "medianAbsErrorM": round(hs["2012 USACE"]["median_absolute_residual_m"], 3), "p90AbsErrorM": round(hs["2012 USACE"]["p90_absolute_residual_m"], 3)},
            "note": "The grid averages ~0.23 m deeper than ENC soundings. #1344's 1 m maximum-error target is not met (max 4.46 m, 100 holdouts over 1 m; see holdoutOutliers).",
        },
        "holdoutOutliers": [],
        "sources": [compact({"id": r["source_id"], "licence": text(r["licence"]), "years": text(r["survey_year"]), "resolutionM": num(r["resolution_m"], 2),
                             "cellsUsed": intval(r["cells_used"]), "sha256": text(r["sha256"]), "family": "noaa-bluetopo" if "BlueTopo" in (r["title"] or "") else "noaa-cudem" if "CUDEM" in (r["title"] or "") or "ncei" in (r["url"] or "").lower() else "noaa-cusp"})
                    for r in clean_srcs],
        "sourceFamilies": ["noaa-bluetopo", "noaa-cudem", "noaa-cusp", "noaa-coops"],
    }
    outl = cs.read_csv(S["water/bathymetry-holdout-over-1m.csv"], local)
    for r in outl:
        r = screen.row("water/bathymetry-holdout-over-1m.csv", r, ["source_url"])
        if r:
            header["holdoutOutliers"].append([num(r["x_m"], 2), num(r["z_m"], 2), num(r["observed_elevation_m_navd88"], 2), num(r["grid_elevation_m_navd88"], 2)])
    header["holdoutOutliersFormat"] = "[x, z, observed m NAVD88, grid m NAVD88]"
    write_json("bathymetry.json", header)
    return header


# ---------------------------------------------------------------------------------------------- seawalls (#1343)

HARD = {"vertical_seawall", "bulkhead", "quay"}


def crest_basis(p) -> str:
    if p.get("crest_m_navd88") is None:
        return "open"
    return "measured" if p.get("crest_method") == "lidar_wall_top_strip" or p.get("basis") == "measured" else "estimated"


def seg_record(p, geom, fid, scope=None):
    cb = crest_basis(p)
    rec = {
        "id": fid, "area": p["area"], "type": p["type"], "pts": pts(geom),
        "crest": num(p.get("crest_m_navd88"), 3), "crestBasis": cb,
        "crestP05": num(p.get("crest_p05_m"), 3) if cb != "open" else None,
        "crestP95": num(p.get("crest_p95_m"), 3) if cb != "open" else None,
        "uncertaintyM": num(p.get("uncertainty_m"), 2) if cb != "open" else None,
        "confidence": p.get("confidence"),
        "geometryBasis": p.get("type_basis"),
        "capWidthM": num(p.get("cap_width_m"), 2),
        "faceMaterial": text(p.get("face_material")),
        "railing": text(p.get("railing")),
        "surveyYear": p.get("survey_year") if cb != "open" else None,
        "ref": p.get("edge_id"),
        "scope": scope,
    }
    return compact(rec)


def build_seawalls(S, local, screen, gen):
    top_src = S["water/seawall-crests-additions.geojson"]
    top = cs.read_json(top_src, local)
    if top_src.handoff == "handoff-5c":  # no additive 6c-style drop: the newest file is the whole register
        v3, top = top, {"features": []}
    else:
        v3 = cs.read_json(older(top_src, "handoff-5c", 3), local)
    fname5, fname6 = "water/seawall-crests-additions-v3.geojson (5c)", "water/seawall-crests-additions-v4.geojson (6c)"
    parents = {}
    for f in v3["features"]:
        p = screen.row(fname5, f["properties"], ["source_url", "geometry_source_url"])
        if p is None:
            continue
        parents[p["edge_id"]] = (p, f["geometry"]["coordinates"])
    cuts = defaultdict(list)       # parent id -> [(s0, s1)]
    replaced_whole = {}
    adds = []
    for f in top["features"]:
        p = screen.row(fname6, f["properties"], ["source_url", "geometry_source_url"])
        if p is None:
            continue
        scope = p.get("replacement_scope")
        par = p.get("replaces")
        if scope == "parent_alignment_only" and par:
            replaced_whole[par] = (p, f["geometry"]["coordinates"])
        elif scope == "sampled_parent_interval" and par:
            cuts[par].append((float(p["parent_interval_start_m"]), float(p["parent_interval_end_m"])))
            adds.append((p, f["geometry"]["coordinates"], "trace"))
        else:
            adds.append((p, f["geometry"]["coordinates"], "inboard" if scope == "inboard_companion_to_riprap" else scope))
    # Sidecars: cap widths (6c traces), face material (5c edges or 6c traces), railing sites.
    widths = {}
    for r in cs.read_csv(S["water/seawall-cap-widths.csv"], local):
        r = screen.row("water/seawall-cap-widths-v4.csv", r, ["source_url"])
        if r:
            widths[r["trace_6c_id"]] = (num(r["visible_cap_width_m"], 2), num(r["working_uncertainty_m"], 2))
    faces = {}
    for r in cs.read_csv(S["water/seawall-face-material.csv"], local):
        r = screen.row("water/seawall-face-material-v4.csv", r, ["source_url"])
        if r:
            faces[r["wall_reference_id"]] = (r["face_material"], r["cap_material"])
    segs = []
    missing_parent = []
    for pid, (p, g) in sorted(parents.items()):
        if pid in replaced_whole:
            q, g2 = replaced_whole[pid]
            segs.append(seg_record(q, g2, q["edge_id"], "replacesParent"))
            continue
        iv = sorted(cuts.get(pid, []))
        if not iv:
            segs.append(seg_record(p, g, pid))
            continue
        L = polyline_length(g)
        keep, s = [], 0.0
        for a, b in iv:
            if a - s > 0.5:
                keep.append((s, a))
            s = max(s, b)
        if L - s > 0.5:
            keep.append((s, L))
        for i, (a, b) in enumerate(keep):
            piece = cut(g, a, b)
            if len(piece) >= 2:
                segs.append(seg_record(p, piece, f"{pid}~{i + 1}", "remainder"))
    for p, g, kind in adds:
        if kind == "trace" and p["replaces"] not in parents:
            missing_parent.append(p["edge_id"])
        segs.append(seg_record(p, g, p["edge_id"], kind))
    for s in segs:
        w = widths.get(s["id"])
        if w:
            s["capWidthM"], s["capWidthUncertaintyM"] = w
        fm = faces.get(s["id"]) or faces.get(s["id"].split("~")[0])
        if fm:
            s["faceMaterial"], s["capMaterial"] = fm[0], fm[1]
    segs.sort(key=lambda s: s["id"])
    # Coverage of hard walls (vertical seawall, bulkhead, quay) by length, from the assembled register.
    cov = defaultdict(lambda: Counter())
    for s in segs:
        if s["type"] not in HARD:
            continue
        L = polyline_length(s["pts"])
        for area in (s["area"], "total"):
            cov[area][s["crestBasis"]] += L
            cov[area]["all"] += L
    coverage = {}
    for area, c in sorted(cov.items()):
        tot = c["all"] or 1
        coverage[area] = {"hardM": round(c["all"], 1), "measuredM": round(c["measured"], 1), "estimatedM": round(c["estimated"], 1),
                          "openM": round(c["open"], 1), "measuredPct": round(100 * c["measured"] / tot, 1),
                          "estimatedPct": round(100 * c["estimated"] / tot, 1), "openPct": round(100 * c["open"] / tot, 1)}
    codex_cov = {}
    for r in cs.read_csv(S["water/seawall-crest-coverage.csv"], local):
        codex_cov[r["area"]] = {"anyCrestPct": num(r["combined_any_percent"], 2), "thresholdCrestPct": num(r["combined_threshold_percent"], 2),
                                "hardM": num(r["hard_m"], 1), "anyCrestM": num(r["combined_any_crest_m"], 1)}
    railings = []
    for r in cs.read_csv(S["water/seawall-railing-evidence.csv"], local):
        r = screen.row("water/seawall-railing-evidence-v4.csv", r, ["source_url"])
        if r:
            railings.append(compact({"id": r["evidence_id"], "area": r["area"], "site": r["site"], "railing": r["railing"],
                                     "status": r["observation_status"], "edge": text(r["matched_edge_id"]), "date": text(r["publication_date"])}))
    controls = []
    for r in cs.read_csv(S["water/brickell-key-permit-aligned-cap-strips.csv"], local):
        r = screen.row("water/brickell-key-permit-aligned-cap-strips.csv", r, ["lidar_tiles"])
        if r:
            controls.append({"id": r["strip_id"], "x": num(r["x_m"], 2), "z": num(r["z_m"], 2), "crest": num(r["crest_p50_m_navd88"], 3),
                             "uncertaintyM": num(r["estimated_vertical_uncertainty_m"], 2), "basis": "measured", "kind": "permit-aligned cap strip", "edge": r["related_5c_edge_id"]})
    bk = cs.read_json(S["water/brickell-key-inboard-crest-controls.geojson"], local)
    for f in bk["features"]:
        p = screen.row("water/brickell-key-inboard-crest-controls.geojson", f["properties"], ["source_url"])
        if p:
            c = f["geometry"]["coordinates"]
            pid = p.get("control_id") or p.get("id") or f.get("id")
            crest = next((p[k] for k in ("crest_m_navd88", "crest_p50_m_navd88", "elevation_m_navd88") if p.get(k) is not None), None)
            controls.append(compact({"id": pid, "x": num(c[0], 2), "z": num(c[1], 2), "crest": num(crest, 3), "basis": "measured",
                                     "uncertaintyM": num(p.get("uncertainty_m"), 2), "kind": "inboard coping point"}))
    inspection = []
    for r in cs.read_csv(S["water/fisher-shoreline-inspection-evidence.csv"], local):
        r = screen.row("water/fisher-shoreline-inspection-evidence.csv", r, ["source_url"])
        if r:
            inspection.append(compact({"section": intval(r["inspection_section"]), "where": r["location_description"], "lengthM": num(r["length_m_published"], 1),
                                       "type": r["type"], "faceMaterial": text(r["face_material"]),
                                       "capWidthM": [num(r["cap_width_min_m_published"], 2), num(r["cap_width_max_m_published"], 2)] if r["cap_width_min_m_published"] else None,
                                       "capRangeNavd88": [num(r["regional_cap_low_m_navd88"], 2), num(r["regional_cap_high_m_navd88"], 2)] if r["regional_cap_low_m_navd88"] else None,
                                       "railing": text(r["railing_in_source_photo"]), "basis": r["basis"]}))
    counts = Counter(s["crestBasis"] for s in segs)
    out = {
        "generated": gen,
        "format": "segments: pts = polyline [[x, z]] local metres; crest m NAVD88 (null = open); crestBasis measured|estimated|open; "
                  "scope: remainder = the part of a 5c reach outside a 6c trace, trace = 6c cap trace replacing that interval, "
                  "inboard = 6c cap inside a charted riprap toe (the toe stays), replacesParent = 6c non-wall revision",
        "datum": "NAVD88 metres, 2021 NOAA LiDAR (GEOID18)",
        "rules": "Never present an estimated crest as measured. Estimates are LiDAR strip proxies at an image edge, +-0.45 m; measured caps are +-0.15-0.20 m. 'open' hard walls have no crest: use a local rule (ground + typical cap) and flag it.",
        "counts": dict(sorted(counts.items())),
        "segmentCount": len(segs),
        "coverage": coverage,
        "codexCoverage": {"note": "Codex 6c coverage-v4 (any crest incl. estimates, and crests meeting its measurement threshold), by charted hard-wall length", "areas": codex_cov},
        "segments": segs,
        "controls": sorted(controls, key=lambda c: c["id"]),
        "railings": railings,
        "fisherInspection": inspection,
        "sourceFamilies": ["noaa-lidar-2021", "noaa-imagery-2023", "usda-naip", "noaa-enc", "noaa-cusp", "usace-permits", "fisher-island-inspection", "city-miami", "city-miami-beach", "osm"],
    }
    if missing_parent:
        out["tracesWithoutParent"] = sorted(missing_parent)
    from codex_water_ground import apply_seawall_audit
    apply_seawall_audit(S, local, screen, out)
    write_json("seawalls.json", out)
    return out


# ---------------------------------------------------------------------------------------------- beach + kerb (#1338/#1341)

def build_beach(S, local, screen, gen):
    fname = "ground/beach-profiles-additions-v3.csv"
    rows = cs.read_csv(S["ground/beach-profiles-additions.csv"], local)
    surf_codes: list[str] = []
    profiles = {}
    stations = withheld = 0
    for r in rows:
        r = screen.row(fname, r, ["source_url"])
        if r is None:
            continue
        stations += 1
        pid = r["profile_id"]
        pr = profiles.setdefault(pid, {"id": pid, "street": r["street"], "z": num(r["z_m"], 2), "x0": num(r["x_m"], 2),
                                       "stationM": [], "ground": [], "raw": [], "surface": [], "status": [],
                                       "groundBasis": r["basis"], "confidence": r["confidence"], "uncertaintyM": num(r["uncertainty_m"], 2),
                                       "stationZero": r["station_zero_description"]})
        s = r["surface"] or "unknown"
        if s not in surf_codes:
            surf_codes.append(s)
        g = num(r["ground_m_navd88"], 2)
        if g is None:
            withheld += 1
        pr["stationM"].append(num(r["station_m"], 2))
        pr["ground"].append(g)
        pr["raw"].append(num(r["raw_dem_m_navd88"], 2))
        pr["surface"].append(s)
        pr["status"].append(r["ground_status"] or "")
    codes = sorted(surf_codes)
    ctrl = {r["profile_id"]: r for r in cs.read_csv(S["ground/beach-profile-controls.csv"], local)}
    kerb = {r["profile_id"]: r for r in cs.read_csv(S["ground/ocean-drive-east-kerb.csv"], local)}
    out_profiles, spacings = [], []
    for pid in sorted(profiles, key=lambda k: (profiles[k]["z"] * -1, k)):
        p = profiles[pid]
        st = p.pop("stationM")
        sp = sorted({round(b - a, 2) for a, b in pairwise(st[:-1])})
        spacings += sorted({round(b - a, 2) for a, b in pairwise(st)})
        p["step"] = sp[0] if len(sp) == 1 else None
        if p["step"] is None:
            p["stations"] = st
        else:
            p["lastStationM"] = st[-1]  # the waterline end: not on the 2 m lattice
        p["surface"] = [codes.index(s) for s in p["surface"]]
        # raw DEM only where it differs from usable ground (withheld or hydroflattened stations)
        p["rawWhereWithheld"] = [[i, v] for i, (g, v) in enumerate(zip(p["ground"], p.pop("raw"))) if g is None and v is not None]
        stats = Counter(p.pop("status"))
        p["groundStatus"] = dict(sorted(stats.items()))
        c = ctrl.get(pid)
        if c:
            p["waterlineX"] = num(c["waterline_x_m"], 2)
            p["wetSandStartX"] = num(c["wet_sand_start_x_m"], 2)
            p["waterlineUncertaintyM"] = num(c["waterline_horizontal_uncertainty_m"], 2)
            p["waterlineX2025"] = num(c["later_waterline_x_m"], 2)
        k = kerb.get(pid)
        if k:
            screen.row("ground/ocean-drive-east-kerb-v3.csv", k, ["ortho_2023_source_url"])
            p["kerb"] = compact({"x2023": num(k["curb_x_2023_m"], 2), "x2025": num(k["curb_x_2025_m"], 2),
                                 "offsetFromCentreline2023": num(k["offset_from_implied_centerline_2023_m"], 2),
                                 "status": k["edge_status"], "allowanceM": num(k["working_position_allowance_m"], 2)})
        out_profiles.append(compact(p))
    lines = []
    bl = cs.read_json(S["ground/beach-lines-additions.geojson"], local)
    for f in bl["features"]:
        p = screen.row("ground/beach-lines-additions-v3.geojson", f["properties"], ["source_url"])
        if p is None:
            continue
        el = p.get("elevation_m_navd88")
        lines.append(compact({"kind": p["kind"], "pts": pts(f["geometry"]["coordinates"]),
                              "elevation": [num(v, 2) for v in el] if isinstance(el, list) else num(el, 2),
                              "basis": p["basis"], "confidence": p["confidence"], "uncertaintyM": num(p.get("uncertainty_m"), 1),
                              "elevationUncertaintyM": num(p.get("elevation_uncertainty_m"), 2), "imageryDate": p.get("imagery_date")}))
    lines.sort(key=lambda l: l["kind"])
    fdep = cs.read_csv(S["ground/fdep-profile-checks.csv"], local)
    d = [float(r["ground_m_navd88"]) - float(r["noaa_2021_dem_m_navd88"]) for r in fdep if r["ground_m_navd88"] and r["noaa_2021_dem_m_navd88"]]
    for r in fdep:
        screen.row("ground/fdep-profile-checks.csv", r, ["source_url"])
    ad = np.abs(np.array(d))
    kr = [float(k["offset_from_implied_centerline_2023_m"]) for k in kerb.values() if k["offset_from_implied_centerline_2023_m"]]
    kr5 = [float(k["offset_from_implied_centerline_2025_m"]) for k in kerb.values() if k["offset_from_implied_centerline_2025_m"]]
    out = {
        "generated": gen,
        "format": "profiles run east from station zero (x0) along constant z; ground[i] at x0 + i*step (the last at x0 + lastStationM, the 2023 waterline contact), m NAVD88 (null = withheld: hydroflattened, overbuilt or covered); "
                  "surface[i] indexes surfaceCodes; rawWhereWithheld = [index, raw DEM] for withheld stations; lines: pts [[x, z]] with per-vertex elevation",
        "surfaceCodes": codes,
        "resolution": {"stationsRaw": stations, "stationSpacingM": sorted(set(spacings)), "profiles": len(out_profiles),
                       "maxProfileSpacingM": 45, "demCellM": 0.6096, "withheldStations": withheld,
                       "note": "Kept at the source's 2 m station spacing (no decimation needed: ~6k values); the DEM is the 2021 NOAA 2 ft bare-earth DEM."},
        "profiles": out_profiles,
        "lines": lines,
        "kerb": {"note": "Ocean Drive east kerb vs the profiles' station zero (centreline + 5.5 m). Median east offset from the implied centreline: 5.50 m (2023), 5.75 m (2025); sections at intersections/shadow have none.",
                 "medianOffset2023M": round(float(np.median(kr)), 2) if kr else None, "medianOffset2025M": round(float(np.median(kr5)), 2) if kr5 else None,
                 "measuredSections": len(kr)},
        "fdepCheck": {"pairs": len(d), "medianDiffM": round(float(np.median(d)), 3), "medianAbsDiffM": round(float(np.median(ad)), 3),
                      "p90AbsDiffM": round(float(np.percentile(ad, 90)), 3), "note": "FDEP Sept 2020 R-66..R-71 survey minus the 2021 NOAA DEM at the same points"},
        "sourceFamilies": ["noaa-dem-2021", "noaa-imagery-2023", "usda-naip", "fdep-beach-profiles", "osm", "noaa-cusp"],
    }
    write_json("beach.json", out)
    return out


# ---------------------------------------------------------------------------------------------- grade breaks

def build_grade_breaks(S, local, screen, gen):
    src = S["ground/grade-breaks-additions.geojson"]
    newest = cs.read_json(src, local)
    base = None
    if src.handoff != "handoff-4c":
        base = cs.read_json(older(src, "handoff-4c", 1), local)
    review = {r["prior_grade_id"]: r["disposition"] for r in cs.read_csv(S["ground/grade-break-prior-review.csv"], local)}
    replaced = {f["properties"].get("replaces") for f in newest["features"]}
    out_lines, dropped = [], Counter()
    for f in (base or {"features": []})["features"]:
        p = screen.row("ground/grade-breaks-additions.geojson (4c)", f["properties"], ["source_url"])
        if p is None:
            continue
        disp = review.get(p["grade_id"])
        if disp in ("withhold", "superseded") or p["grade_id"] in replaced:
            dropped[disp or "replaced"] += 1
            continue
        out_lines.append(compact({"id": p["grade_id"], "kind": p["kind"], "area": p["area"], "pts": pts(f["geometry"]["coordinates"]),
                                  "upper": num(p["upper_m_navd88"], 3), "lower": num(p["lower_m_navd88"], 3), "basis": p["basis"],
                                  "confidence": p["confidence"], "uncertaintyM": num(p.get("uncertainty_m"), 2),
                                  "note": "bracketing elevations (approach grade vs deck/terrace), not a step height" if p["kind"].startswith("ramp") else None}))
    for f in newest["features"]:
        p = screen.row("ground/grade-breaks-additions-v3.geojson", f["properties"], ["source_url"])
        if p is None:
            continue
        out_lines.append(compact({"id": p["grade_id"], "kind": p["kind"], "area": p["area"], "pts": pts(f["geometry"]["coordinates"]),
                                  "upper": num(p["upper_m_navd88"], 3), "lower": num(p["lower_m_navd88"], 3), "riseM": num(p.get("median_profile_rise_m"), 3),
                                  "basis": p["basis"], "confidence": p["confidence"], "upperSide": p.get("upper_side_along_feature"),
                                  "within0p15m": p.get("relative_0p15m_target_met"), "horizontalSpec95M": num(p.get("lidar_horizontal_spec_95pct_m"), 2),
                                  "replaces": p.get("replaces")}))
    out_lines.sort(key=lambda l: l["id"])
    out = {"generated": gen,
           "format": "lines: pts [[x, z]] local metres; upper/lower m NAVD88 either side; upperSide is left/right walking along pts; ramp_start/ramp_end are estimated joins between approach grade and deck",
           "counts": dict(sorted(Counter(l["basis"] for l in out_lines).items())), "kinds": dict(sorted(Counter(l["kind"] for l in out_lines).items())),
           "droppedPrior": dict(sorted(dropped.items())), "lines": out_lines,
           "sourceFamilies": ["noaa-lidar-2021", "noaa-dem-2021", "usda-naip", "noaa-imagery-2023"]}
    from codex_water_ground import ground_audit
    ground_audit(S, local, screen, out_lines, out)
    out_lines.sort(key=lambda l: l["id"])
    out["counts"] = dict(sorted(Counter(l["basis"] for l in out_lines).items()))
    out["kinds"] = dict(sorted(Counter(l["kind"] for l in out_lines).items()))
    write_json("grade-breaks.json", out)
    return out


# ---------------------------------------------------------------------------------------------- bridges (#1339/#1449)

def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


LANE_MATCH = {  # lanes-additions crossing -> bridge row names it covers (own ids: no crossings.json on this branch)
    "MacArthur Causeway west / ICW": ["MacArthur Causeway west / ICW"],
    "MacArthur Causeway east": ["MacArthur Causeway east / Miami Beach Channel"],
    "I-395 Signature Bridge": ["I-395 Signature Bridge"],
    "Venetian Causeway": ["Venetian Causeway"],
    "Rickenbacker West Bridge": ["Rickenbacker Causeway West Bridge"],
    "Rickenbacker William Powell Bridge": ["William Powell Bridge / Rickenbacker ICW"],
    "Rickenbacker Bear Cut Bridge": ["Bear Cut Bridge"],
    "Port Boulevard": ["Port Boulevard / Dodge Island Bridge"],
}


def build_bridges(S, local, screen, gen):
    fname = "crossings/bridge-clearances-additions-v3.csv"
    primary_vals = ["vertical_clearance_closed_m", "soffit_m_navd88", "soffit_mhw_m_navd88", "soffit_uncertainty_m", "uncertainty_m", "clearance_scope", "clearance_use"]
    backs = {"source_url": primary_vals, "screening_source_url": ["screening_vertical_m"], "road_design_source_url": ["road_design_min_m", "road_design_scope"],
             "alternate_vertical_source_url": ["alternate_vertical_clearance_m"], "horizontal_source_url": ["horizontal_clearance_m", "horizontal_basis"],
             "opening_source_url": ["opening_schedule"]}
    rows = []
    withheld = []
    for r0 in cs.read_csv(S["crossings/bridge-clearances-additions.csv"], local):
        r = screen.row(fname, r0, [], backs)   # keep identity (NBI ids are FHWA) even if the clearance source is county
        if county(r0.get("source_url")):
            withheld.append(r0["bridge_name"])
        name = r["bridge_name"]
        rec = compact({
            "id": slug(name), "name": name, "nbi": [x for x in (r.get("nbi_id") or "").split("|") if x],
            "passage": r.get("passage"), "openingType": text(r.get("opening_type")),
            "clearanceM": num(r.get("vertical_clearance_closed_m"), 3), "clearanceDatum": text(r.get("clearance_datum")) if r.get("vertical_clearance_closed_m") else None,
            "clearanceScope": text(r.get("clearance_scope")),
            "horizontalM": num(r.get("horizontal_clearance_m"), 3), "horizontalBasis": text(r.get("horizontal_basis")),
            "soffitNavd88": num(r.get("soffit_m_navd88"), 3), "soffitBasis": text(r.get("soffit_basis")) if r.get("soffit_m_navd88") else None,
            "localMhwNavd88": num(r.get("soffit_mhw_m_navd88"), 3),
            "soffitUncertaintyM": num(r.get("soffit_uncertainty_m"), 2),
            "screeningClearanceM": num(r.get("screening_vertical_m"), 3),
            "alternateClearanceM": num(r.get("alternate_vertical_clearance_m"), 3),
            "roadClearanceMinM": num(r.get("road_design_min_m"), 3), "roadClearanceScope": text(r.get("road_design_scope")),
            "basis": r.get("basis"), "confidence": r.get("confidence"),
            "withheld": "clearance source is a county document: value not shipped" if county(r0.get("source_url")) else None,
        })
        rows.append(rec)
    lanes = {}
    for r0 in cs.read_csv(S["crossings/lanes-additions.csv"], local):
        r = screen.row("crossings/lanes-additions.csv", r0, ["source_url"], {"corroboration_url": []})
        if r is None:
            continue
        lanes[r["crossing"]] = compact({"eastbound": intval(r.get("lanes_eastbound")), "westbound": intval(r.get("lanes_westbound")),
                                        "eachWay": intval(r.get("lanes_each_way")), "status": r.get("asset_status"), "basis": r.get("basis"),
                                        "confidence": r.get("confidence"), "note": text(r.get("notes"))})
    unmatched = []
    for crossing, ln in sorted(lanes.items()):
        names = LANE_MATCH.get(crossing, [crossing])
        hit = [b for b in rows if any(b["name"] == n or b["name"].startswith(n) for n in names)]
        if not hit:
            unmatched.append(crossing)
        for b in hit:
            b["lanes"] = ln
    rows.sort(key=lambda b: b["id"])
    obs = cs.read_csv(S["crossings/bridge-source-observations.csv"], local)
    nobs = sum(1 for r in obs if screen.row("crossings/bridge-source-observations-v3.csv", r, ["source_url"]))
    out = {"generated": gen,
           "idNote": "Own ids (slug of the bridge name): assets/miami/crossings.json (MI4) is not on this branch. Join on `nbi` (FHWA structure numbers) when it lands.",
           "format": "clearanceM above clearanceDatum (MHW unless stated) at the stated passage; soffitNavd88 = clearance + local MHW (m NAVD88); lanes per direction",
           "bridges": rows, "laneRowsUnmatched": unmatched, "clearanceWithheld": sorted(set(withheld)), "observationsKept": nobs,
           "gaps": ["I-395 Signature Bridge: as-built minimum, structure ids and absolute soffit open (design minimum 7.62 m over roads east of the FEC, 19 ft west)",
                    "Venetian fixed spans: 1.346 m above MHW at the middle span centre only; full-width minima open",
                    "Rickenbacker West: clearance withheld (county drawing basis)"],
           "sourceFamilies": ["fhwa-nbi", "noaa-coast-pilot", "noaa-enc", "uscg", "federal-register", "fdot-d6", "noaa-coops", "i395-project"]}
    from codex_water_bridges import build_bridges_6c   # 6c interstate decks, Venetian spans, Signature inventory, datum crosswalk
    build_bridges_6c(S, local, screen, gen, out)
    write_json("bridges.json", out)
    return out


# ---------------------------------------------------------------------------------------------- marinas

def _no_county_design(note):
    """The X44 ramp's planned toe (-4.5 ft NGVD) is quoted from the county permit: drop that sentence."""
    if not note:
        return note
    return " ".join(x for x in re.split(r"(?<=\.)\s+", note) if "NGVD" not in x) or None


def build_marinas(S, local, screen, gen):
    rows = []
    for r0 in cs.read_csv(S["water/marinas-additions.csv"], local):
        r = screen.row("water/marinas-additions-v4.csv", r0, ["source_url"], {"position_source_url": [], "depth_source_url": []})
        if r is None:
            continue
        x, z = num(r.get("x_m"), 2), num(r.get("z_m"), 2)
        rows.append(compact({
            "id": r["marina_id"], "name": r["name"], "x": x, "z": z,
            "position": "missing" if x is None else (r.get("position_basis") or None),
            "positionAllowanceM": num(r.get("position_working_allowance_m"), 1),
            "gridScope": text(r.get("grid_scope")), "outsideGridM": num(r.get("distance_outside_grid_m"), 1),
            "slips": intval(r.get("slip_count")), "maxVesselM": num(r.get("max_vessel_m"), 2),
            "bedNavd88": num(r.get("basin_depth_m_navd88"), 2), "bedBasis": text(r.get("depth_basis")) if r.get("basin_depth_m_navd88") else None,
            "bedSpreadM": num(r.get("depth_spread_m"), 2), "basis": r.get("basis"), "confidence": r.get("confidence"),
            "status": text(r.get("facility_status")), "note": _no_county_design(text(r.get("notes"))),
        }))
    ctrl = cs.read_csv(S["water/marina-position-controls.csv"], local)
    for r in ctrl:
        screen.row("water/marina-position-controls-v4.csv", r, ["position_source_url"], {"position_support_url": []})
    x44 = []
    for r0 in cs.read_csv(S["water/x44-ramp-approach.csv"], local):
        r = screen.row("water/x44-ramp-approach-v3.csv", r0, [])
        x44.append([num(r["x_m"], 1), num(r["z_m"], 1), num(r["distance_from_shore_control_m"], 2), num(r["bluetopo_bed_m_navd88"], 2), r["interpretation"]])
    rows.sort(key=lambda m: m["id"])
    out = {"generated": gen,
           "format": "x, z local metres (missing when the source gives no position); bedNavd88 = median of small water-cell windows (estimate)",
           "marinas": rows,
           "missingPosition": [m["id"] for m in rows if "x" not in m],
           "offGrid": [m["id"] for m in rows if m.get("gridScope") in ("off_grid", "outside_map_box")],
           "x44Approach": {"format": "[x, z, distance from shore control m, BlueTopo bed m NAVD88, interpretation]", "samples": x44,
                           "note": "Watson seaplane/X44 ramp shore control (-4567, -915) +-6 m; ramp bed, toe and slip count open"},
           "sourceFamilies": ["operators", "city-miami", "faa", "usda-naip", "noaa-bluetopo", "osm"]}
    from codex_water_ground import x44_bed_stations
    bed = x44_bed_stations(S, local, screen)
    if bed:
        out["x44Approach"]["bedStations"] = bed
    write_json("marinas.json", out)
    return out


# ---------------------------------------------------------------------------------------------- PortMiami (#1347)

PORT_BACKS = {"length_source_url": ["length_published_m"], "status_source_url": ["status_observed_date"],
              "contract_source_url": ["forecast_contract_end"], "latest_published_context_url": ["latest_published_context_date"],
              "official_design_levels_source_url": ["official_design_at_least_levels"],
              "garage_design_levels_source_url": ["garage_design_levels", "garage_parking_spaces"],
              "scheduled_boarding_bridge_source_url": ["scheduled_boarding_bridge_delivery"],
              "future_project_source_url": [], "project_status_source_url": ["project_phase"],
              "portwide_north_bulkhead_design_goal_source_url": ["portwide_north_bulkhead_design_goal_ft", "portwide_north_bulkhead_design_goal_datum"],
              "posted_vehicle_height_limit_source_url": ["posted_vehicle_height_limit_m"], "future_garage_source_url": [],
              "tariff_source_url": [], "berth_context_url": []}

PORT_KEEP = ["name", "kind", "terminal", "berth_id", "berth_group", "asset_status", "observed_date", "basis", "geometry_basis", "geometry_license",
             "confidence", "uncertainty_m", "height_m", "height_basis", "height_reference", "height_uncertainty_m", "height_boom_down_m", "height_boom_up_m",
             "roof_m_navd88", "ground_m_navd88", "crest_m_navd88", "crest_basis", "crest_uncertainty_m", "length_m", "length_basis", "length_published_m",
             "crane_number", "crane_colour", "rail_gauge_m", "headwall_height_m", "headwall_crest_m_navd88", "interior_bore_diameter_m",
             "approach_reference_m_navd88", "posted_vehicle_height_limit_m", "original_ground_m_navd88", "construction_stage", "forecast_completion",
             "forecast_contract_end", "floors_up", "cranes_in_2026", "enclosed_in_2026", "official_design_at_least_levels", "garage_design_levels",
             "garage_parking_spaces", "contractor_erection_update_date", "contractor_target_operational", "scheduled_boarding_bridge_delivery",
             "opened_date", "published_overall_length_m", "published_overall_width_m", "stacking_block_count", "stack_alignment_true_deg",
             "project_phase", "ramp_start_coords", "notes"]


def camel(k: str) -> str:
    k = k.replace("_m_navd88", "_navd88")
    head, *rest = k.split("_")
    return head + "".join(w[:1].upper() + w[1:] for w in rest)


def geom_local(g):
    t, c = g["type"], g["coordinates"]
    if t == "Point":
        return {"type": t, "pt": [round(c[0], 2), round(c[1], 2)]}
    if t == "LineString":
        return {"type": t, "pts": pts(c)}
    if t == "Polygon":
        return {"type": t, "rings": [pts(r) for r in c]}
    raise ValueError(t)


def build_port(S, local, screen, gen):
    src = S["islands/dodge-island-portmiami/features-additions.geojson"]
    newest = cs.read_json(src, local)
    base = cs.read_json(older(src, "handoff-4c", 1), local) if src.handoff != "handoff-4c" else {"features": []}
    feats = {}
    for f in base["features"]:
        p = screen.row("islands/dodge-island-portmiami/features-additions.geojson (4c)", f["properties"], ["source_url", "geometry_source_url"], PORT_BACKS)
        if p is not None:
            feats[f["id"]] = (p, f["geometry"], "4c")
    for f in newest["features"]:
        p = screen.row("islands/dodge-island-portmiami/features-additions-v3.geojson (5c)", f["properties"], ["source_url", "geometry_source_url"], PORT_BACKS)
        if p is None:
            continue
        old = feats.get(p.get("replaces"))
        if old and old[0].get("length_published_m") is not None and "length_published_m" not in p:
            pass  # a county-backed published length was dropped: the 4c value is county-backed too, nothing to carry
        feats[p.get("replaces") or f["id"]] = (p, f["geometry"], "5c")
    features = []
    for fid, (p, g, h) in sorted(feats.items()):
        rec = {"id": fid, "handoff": h, **geom_local(g)}
        for k in PORT_KEEP:
            v = p.get(k)
            if v is None or v == "":
                continue
            if k == "ramp_start_coords":
                v = pts(v)
            rec[camel(k)] = v
        features.append(rec)
    yard = cs.read_json(S["islands/dodge-island-portmiami/cargo-yard-blocks.geojson"], local)
    groups = []
    for f in yard["features"]:
        p = screen.row("islands/dodge-island-portmiami/cargo-yard-blocks-v3.geojson", f["properties"], ["source_url"])
        if p:
            g = f["geometry"]
            if g["type"] == "Polygon":   # 6c: Dec 2026 storage polygons (~10 m source pixels); keep the ring and a centroid
                ring = g["coordinates"][0]
                cx = sum(q[0] for q in ring) / len(ring)
                cz = sum(q[1] for q in ring) / len(ring)
                groups.append([round(cx, 1), round(cz, 1), p.get("status") or "polygon", p.get("visual_sector") or p.get("kind", ""),
                               [[round(q[0], 1), round(q[1], 1)] for q in ring], p.get("area_ha_approx")])
            else:
                c = g["coordinates"]
                groups.append([round(c[0], 1), round(c[1], 1), p["status"], p["visual_sector"]])
    groups.sort()
    ym = yard["metadata"]
    fleet = []
    for r in cs.read_csv(S["islands/dodge-island-portmiami/crane-fleet.csv"], local):
        r = screen.row("islands/dodge-island-portmiami/crane-fleet-v3.csv", r, ["operator_source_url"])
        if r:
            fleet.append(compact({"id": r["operating_id"], "maker": text(r["manufacturer"]), "year": intval(r["published_service_year"]), "wharf": text(r["published_wharf_checked_2026_12_11"]),
                                  "status": text(r["operator_status"]), "outreachM": num(r["max_outreach_m"], 1), "liftHeightM": num(r["max_hoisting_height_under_spreader_m"], 1)}))
    observed = []
    for r in cs.read_csv(S["islands/dodge-island-portmiami/crane-serial-crosswalk.csv"], local):
        r = screen.row("islands/dodge-island-portmiami/crane-serial-crosswalk-v3.csv", r, ["imagery_source_url"], PORT_BACKS)
        if r:
            observed.append(compact({"id": r["prior_observation_id"], "x": num(r["x_m"], 1), "z": num(r["z_m"], 1), "wharf": text(r["inherited_wharf_hint"]),
                                     "candidates": [c for c in r["candidate_operating_ids"].split("|") if c], "match": r["match_state"], "date": r["observed_date"]}))
    ships = []
    for r in cs.read_csv(S["islands/dodge-island-portmiami/typical-ships.csv"], local):
        r = screen.row("islands/dodge-island-portmiami/typical-ships-v3.csv", r, ["source_url"], PORT_BACKS)
        if r:
            ships.append(compact({"terminal": r["terminal"], "class": r["typical_ship_class"], "lengthM": num(r["length_m"], 1), "beamM": num(r["beam_m"], 1),
                                  "airDraftM": num(r["air_draft_m"], 1), "airDraftBasis": text(r.get("air_draft_basis")), "airDraftUncertaintyM": num(r.get("air_draft_uncertainty_m"), 1),
                                  "funnel": [c for c in (r.get("funnel_colours_hex") or "").split("|") if c], "funnelBasis": text(r.get("funnel_colour_basis")),
                                  "basis": r["basis"], "confidence": r["confidence"], "representative": text(r.get("representative_vessel"))}))
    tg = next((f for f in features if f.get("terminal") == "G" and f["kind"] == "cruise_terminal"), None)
    stage = compact({"featureId": tg["id"] if tg else None, "assetStatus": tg.get("assetStatus") if tg else None, "stage": tg.get("constructionStage") if tg else None,
                     "steelErectionUpdate": tg.get("contractorErectionUpdateDate") if tg else None, "forecastCompletion": tg.get("forecastCompletion") if tg else None,
                     "targetOperational": tg.get("contractorTargetOperational") if tg else None, "floorsUp": None,
                     "open": "December 2026 floor count, cranes, enclosure, roof and top-of-steel height are unverified; the polygon is the Nov 2025 construction envelope (+-20 m)"})
    out = {"generated": gen,
           "format": "features: Point pt / LineString pts / Polygon rings in local metres; heights m (structural above grade unless *Navd88)",
           "features": features, "kinds": dict(sorted(Counter(f["kind"] for f in features).items())),
           "cargoYard": {"format": "[x, z, counted|uncertain|polygon, sector, ring?, areaHa?] (ring and area only on the Dec 2026 polygons)", "groups": groups, "observed": ym.get("observation_date"),
                         "distinctGroups": ym.get("distinct_visible_storage_groups") or len(groups), "uncertainExcluded": ym.get("uncertain_groups_excluded"),
                         "note": "Visible container storage groups in the Nov 2025 ortho, before the June 2026 yard phase II; the operator block count is unverified."},
           "cranes": {"fleet": fleet, "observed": observed, "note": "13 operating ids; matches between ids and the 2025 rail positions are unresolved."},
           "typicalShips": ships,
           "terminalG": stage,
           "sourceFamilies": ["usda-naip", "noaa-lidar-2021", "osm", "operators", "port-builders", "portmiami-tunnel"]}
    import codex_water_port   # 6c tunnel portals, berth caps, crane rails, Terminal G state
    extra = codex_water_port.build_port_6c(S, local, screen, gen)
    out["terminalG"].update(extra.pop("terminalG", {}))
    out.update(extra)
    SOURCE_FAMILIES.update({k: v for k, v in codex_water_port.FAMILIES.items() if k not in SOURCE_FAMILIES})
    out["sourceFamilies"] = sorted(set(out["sourceFamilies"]) | set(codex_water_port.USED))
    write_json("port.json", out)
    return out


# ---------------------------------------------------------------------------------------------- sources, register

SOURCE_FAMILIES = {
    "noaa-bluetopo": ("NOAA Office of Coast Survey, BlueTopo / National Bathymetric Source (incl. USACE Jacksonville District and NOAA NGS surveys)", "CC0 1.0 (selected contributions only)", "https://nauticalcharts.noaa.gov/data/bluetopo.html"),
    "noaa-cudem": ("NOAA NCEI Continuously Updated DEM (CUDEM) ninth arc-second topobathy", "US federal public domain", "https://www.ncei.noaa.gov/products/coastal-elevation-models"),
    "noaa-cusp": ("NOAA NGS Continually Updated Shoreline Product (CUSP)", "US federal public domain (credit NOAA NGS)", "https://geodesy.noaa.gov/dist_shoreline/"),
    "noaa-coops": ("NOAA CO-OPS tidal datums, Virginia Key 8723214 and nearby stations", "US federal public domain", "https://tidesandcurrents.noaa.gov/"),
    "noaa-lidar": ("NOAA Office for Coastal Management, 2021 Miami-Dade topobathy LiDAR point cloud (Digital Coast; bridge deck and clearance sampling)", "US federal public domain / CC0", "https://www.fisheries.noaa.gov/inport/item/76028"),
    "noaa-lidar-2021": ("NOAA Office for Coastal Management, 2021 Miami-Dade topobathy LiDAR (Digital Coast)", "US federal public domain / CC0", "https://www.fisheries.noaa.gov/inport/item/76028"),
    "noaa-dem-2021": ("NOAA Office for Coastal Management, 2021 LiDAR-derived 2 ft bare-earth DEM", "US federal public domain / CC0", "https://www.fisheries.noaa.gov/inport/item/76039"),
    "noaa-imagery-2023": ("NOAA Office for Coastal Management, October 2023 RGBN coastal imagery", "US federal public domain / CC0", "https://www.fisheries.noaa.gov/inport/item/71599"),
    "noaa-enc": ("NOAA Office of Coast Survey, Electronic Navigational Charts", "US federal public domain", "https://charts.noaa.gov/ENCs/ENCs.shtml"),
    "noaa-coast-pilot": ("NOAA Office of Coast Survey, U.S. Coast Pilot 4", "US federal public domain", "https://nauticalcharts.noaa.gov/publications/coast-pilot/"),
    "usda-naip": ("USDA Farm Production and Business Center, NAIP 2025 imagery", "US federal public domain", "https://www.fpacbc.usda.gov/geo/imagery/naip"),
    "usace-permits": ("US Army Corps of Engineers Jacksonville District, regulatory public notices (SAJ-2025-03081, SAJ-2003-08818)", "US federal public domain", "https://www.saj.usace.army.mil/Missions/Regulatory/Public-Notices/"),
    "fhwa-nbi": ("FHWA National Bridge Inventory 2026", "US federal public domain", "https://www.fhwa.dot.gov/bridge/nbi.cfm"),
    "uscg": ("U.S. Coast Guard Seventh District bridge notices", "US federal public domain", "https://navcen.uscg.gov/"),
    "federal-register": ("Office of the Federal Register (33 CFR 117 drawbridge rules)", "US federal public domain", "https://www.govinfo.gov/"),
    "fdot-d6": ("Florida Department of Transportation, District Six project publications", "Published facts (values only, no geometry)", "https://www.fdot.gov/"),
    "i395-project": ("I-395/SR 836/I-95 design-build project updates (FDOT)", "Published facts (values only)", "https://i395-miami.com/"),
    "fdep-beach-profiles": ("Florida DEP Beach Survey Services, historic shoreline database (R-66..R-71, 2020)", "Florida public records (check only; stats shipped, no geometry)", "https://floridadep.gov/rcp/beach-survey-services"),
    "fisher-island-inspection": ("Fisher Island Community Association, 2023 seawall assessment report", "Published facts (values only)", "https://www.fisherislandfica.com/"),
    "city-miami": ("City of Miami published facts and photos (Miamarina counts, Brickell Bay Drive railing)", "Published facts (values only; photos not bundled)", "https://www.miami.gov/"),
    "city-miami-beach": ("City of Miami Beach commission record (bay-end railings)", "Published facts (values only)", "https://www.miamibeachfl.gov/"),
    "faa": ("FAA Chart Supplement (Watson Island seaplane base X44)", "US federal public domain", "https://aeronav.faa.gov/"),
    "operators": ("Marina, terminal, crane and cruise-line operators' published facts", "Published facts (values only)", ""),
    "usace-ehydro": ("US Army Corps of Engineers Jacksonville District, eHydro hydrographic surveys 26-253 (2026) and 23-191 (2023)", "US federal public domain", "https://navigation.usace.army.mil/Survey/Hydro"),
    "noaa-vdatum": ("NOAA National Geodetic Survey VDatum datum transformation", "US federal public domain", "https://vdatum.noaa.gov/"),
    "port-builders": ("Terminal builders' published dimensions", "Published facts (values only)", ""),
    "portmiami-tunnel": ("Port of Miami Tunnel concessionaire fact sheet", "Published facts (values only)", "https://www.portofmiamitunnel.com/"),
    "osm": ("OpenStreetMap contributors (inherited geometry ids and port footprints)", "ODbL 1.0 (credit (c) OpenStreetMap contributors)", "https://www.openstreetmap.org/copyright"),
}


def build_sources(screen, gen, used: dict[str, list[str]], ref: str):
    fams = {}
    for fam, (credit, lic, url) in SOURCE_FAMILIES.items():
        files = sorted(f for f, fs in used.items() if fam in fs)
        if files:
            fams[fam] = compact({"credit": credit, "licence": lic, "url": url or None, "files": files})
    rej = {f: dict(sorted(c.items())) for f, c in sorted(screen.stats.items()) if c["rows_dropped"] or c["fields_dropped"]}
    out = {"generated": gen, "codexRef": ref,
           "note": "Source families behind assets/miami/water (credits #1558). Rows and fields whose basis is a county source were dropped (docs/MIAMI-ISLAND.md section 5); counts below per input file. "
                   "FDOT District Six's project site (a state agency whose host name contains the county name) is kept as fdot-d6, values only. USACE National Channel Framework channels (water/channels-additions) are not ingested: they are served from an ArcGIS-hosted service URL, which the county marker rule rejects.",
           "families": fams, "countyRejections": rej,
           "notIngested": {"water/channels-additions.geojson": "86 USACE channel features; every source_url is an ArcGIS-hosted service (rejected by the county marker rule even though USACE is federal). Re-source from USACE eHydro/NCF downloads to ship."}}
    write_json("sources.json", out)
    return out


BEGIN, END = "<!-- codex-water:begin (tools/miami/py/codex_water.py rewrites this block) -->", "<!-- codex-water:end -->"


def write_register(sea, bathy, grade, bridges, marinas, port, beach):
    t = sea["coverage"]["total"]
    L = [BEGIN, "", "### Water, ground and port (Codex lane C, #1343 #1344 #1347)", "",
         (f"- **Bathymetry** (`assets/miami/water/bathymetry.bin`): NOAA BlueTopo + CUDEM 10 m grid, quantised to 1 cm. Holdout median absolute error {bathy['accuracy']['all']['medianAbsErrorM']} m, "
         f"bias {bathy['accuracy']['all']['biasM']} m (grid deeper than ENC), max {bathy['accuracy']['all']['maxAbsErrorM']} m: {bathy['accuracy']['all']['over1m']} holdouts are over 1 m, so #1344's 1 m target is not met. "
         f"{bathy['stats']['aboveMhwCells']} water cells sit above MHW and {bathy['stats']['above1mCells']} above +1 m NAVD88 (nearshore topography/structure); they keep their source values."),
         (f"- **Seawall crests** (`seawalls.json`): of {t['hardM'] / 1000:.1f} km of hard wall, {t['measuredPct']}% has a measured 2021 LiDAR cap (+-0.15-0.20 m), "
         f"{t['estimatedPct']}% an **estimated** crest (LiDAR strip proxy at an image edge, +-0.45 m, `crestBasis: estimated`) and {t['openPct']}% none (`open`). "
         "Estimated crests must never be shown as measured; open walls take a local rule and stay flagged. 2021 caps predate rebuilt walls (Fisher resident marina, Brickell Key works)."),
         f"- **Grade breaks** (`grade-breaks.json`): {grade['counts'].get('estimated', 0)} estimated lines (ramp starts/ends are bracketing approach/deck elevations, not step heights) and {grade['counts'].get('measured', 0)} LiDAR-measured lines.",
         (f"- **Beach** (`beach.json`): station zero is Ocean Drive centreline + 5.5 m (kerb median 5.50 m in 2023); dune crest/toe, vegetation and dry-sand lines are estimated image/terrain picks; "
         f"{beach['resolution']['withheldStations']} stations have no usable ground (hydroflattened or overbuilt, raw kept)."),
         "- **Bridges** (`bridges.json`): soffits are published MHW clearances plus local MHW; Venetian fixed spans give the middle-span centre only; Rickenbacker West's drawing-derived clearance is withheld (county document); I-395's as-built soffit is open.",
         (f"- **Marinas** (`marinas.json`): basin beds are medians of small water-cell windows (estimates); {len(marinas['missingPosition'])} without a position ({', '.join(marinas['missingPosition']) or 'none'}), "
         f"{len(marinas['offGrid'])} outside the bathymetry grid."),
         "- **PortMiami** (`port.json`): 45+ footprints/berth lines are imagery estimates (+-20-26 m ends); berth 4-6 crests are 2021 apron proxies; Terminal G is the Nov 2025 construction envelope with its December 2026 stage unverified; cargo groups are a Nov 2025 count before yard phase II.",
         "", END]
    path = DOCS / "approximations.md"
    old = path.read_text()
    block = "\n".join(L) + "\n"
    if BEGIN in old:
        a = old.index(BEGIN)
        b = old.index(END) + len(END)
        new = old[:a] + block.rstrip("\n") + old[b:]
    else:
        if "## Phase notes" not in old:
            raise SystemExit("approximations.md has no '## Phase notes' section: run build.py first")
        new = old.rstrip("\n") + "\n\n" + block
    path.write_text(new)


# ---------------------------------------------------------------------------------------------- main

def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--local", type=Path, help="extracted copy of the Codex branch (repo-relative paths under it)")
    ap.add_argument("--no-register", action="store_true", help="skip docs/miami/approximations.md")
    a = ap.parse_args(argv)
    S = cs.resolve("c")
    ref = next(iter(S.values())).ref
    sha = subprocess.run(["git", "rev-parse", "--short=10", ref], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    gen = f"tools/miami/py/codex_water.py from {ref.removeprefix('origin/')}@{sha}"
    screen = Screen()
    bathy = build_bathymetry(S, a.local, screen, gen)
    from codex_water_bathywest import build_bathywest
    bathywest = build_bathywest(S, a.local, screen, gen)
    sea = build_seawalls(S, a.local, screen, gen)
    beach = build_beach(S, a.local, screen, gen)
    grade = build_grade_breaks(S, a.local, screen, gen)
    bridges = build_bridges(S, a.local, screen, gen)
    marinas = build_marinas(S, a.local, screen, gen)
    port = build_port(S, a.local, screen, gen)
    used = {"bathymetry.json": bathy["sourceFamilies"], "bathymetry-west.json": bathywest["sourceFamilies"], "seawalls.json": sea["sourceFamilies"], "beach.json": beach["sourceFamilies"],
            "grade-breaks.json": grade["sourceFamilies"], "bridges.json": bridges["sourceFamilies"], "marinas.json": marinas["sourceFamilies"],
            "port.json": port["sourceFamilies"]}
    import codex_water_7c  # 7c deltas (crest steps, berth cap evidence, X44 permit, cargo rows) -> water/delta-7c.json
    used["delta-7c.json"] = codex_water_7c.main(a.local)["sourceFamilies"]
    build_sources(screen, gen, used, f"{ref}@{sha}")
    if not a.no_register:
        write_register(sea, bathy, grade, bridges, marinas, port, beach)
    tot = 0
    for f in sorted(OUT_DIR.iterdir()):
        tot += f.stat().st_size
        print(f"{f.name:22s} {f.stat().st_size / 1024:9.1f} KB")
    print(f"{'total':22s} {tot / 1024:9.1f} KB")
    print("seawall coverage (hard walls):", json.dumps(sea["coverage"]["total"]))
    print("county rejections:", json.dumps({k: dict(v) for k, v in screen.stats.items() if v["rows_dropped"] or v["fields_dropped"]}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
