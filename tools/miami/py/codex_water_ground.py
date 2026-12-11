"""Codex 6c water/ground controls: seawall crest audit, Brickell Key permit stations, Fisher/X44 status, X44 ramp bed
stations and the roadway grade-break audit. Hooked into build_seawalls / build_marinas / build_grade_breaks.

Everything stays in packet-local metres (x east, z south of Ocean Drive & 5th). Rows go through the county Screen; URLs
never ship. Blank source fields stay absent and are listed under `gaps`.
"""
from __future__ import annotations

import csv
import math
from collections import Counter

import codex_sources as cs

FT = 0.3048
DISPOSITION = {
    "measured_partial_parent_interval": "remeasured",
    "measured_companion_inboard_cap": "remeasured",
    "charted_crest_withdrawn_nonwall": "non-wall",
    "no_coherent_imagery_aligned_cap_strip": "unresolved",
    "candidate_cap_unconfirmed_in_imagery": "unresolved",
}
OUTCOME_CODE = {"no_coherent_imagery_aligned_cap_strip": "noStrip", "candidate_cap_unconfirmed_in_imagery": "unconfirmed",
                "measured_partial_parent_interval": "partial", "measured_companion_inboard_cap": "inboard",
                "charted_crest_withdrawn_nonwall": "nonWall"}


def _num(v, nd=3):
    if v is None or v == "":
        return None
    try:
        f = float(v)
    except ValueError:
        return None
    return None if math.isnan(f) else round(f, nd)


def _compact(d):
    return {k: v for k, v in d.items() if v is not None and v != [] and v != {}}


def _rows(S, name, local):
    src = S.get(name)
    return None if src is None else cs.read_csv(src, local)


def apply_seawall_audit(S, local, screen, out):
    """Attach the 990-row crest audit to out['segments'] by edge id and add the permit/Fisher controls. Mutates `out`."""
    from codex_water import compact as _c, num, text, intval  # noqa: F401 (same helpers as the ingest)
    segs = out["segments"]
    rows = _rows(S, "water/seawall-crest-audit.csv", local)
    if rows is not None:
        audit = {}
        for r0 in rows:
            r = screen.row("water/seawall-crest-audit-v4.csv", r0, ["source_url"])
            if r is None:
                continue
            disp = DISPOSITION[r["outcome"]]
            low = "below_0.60_m" in r["scope_flags"].split("|")
            audit[r["baseline_edge_id"]] = _compact({
                "disposition": disp, "outcome": OUTCOME_CODE[r["outcome"]], "newId": text(r["new_feature_id"]),
                "scope": r["scope_flags"], "lowCrest": True if low else None,
                "baseCrest": _num(r["baseline_crest_m_navd88"]), "newCrest": _num(r["crest_m_navd88"]),
                "uncertaintyM": _num(r["working_vertical_uncertainty_m"], 2), "parentSpanM": _num(r["supported_parent_span_m"], 1),
                "traceM": _num(r["published_cap_trace_length_m"], 1),
                "imageDate": text(r["imagery_date"])})
        by_new = {a["newId"]: k for k, a in audit.items() if "newId" in a}
        hit = Counter()
        for s in segs:
            base = s["id"].split("~")[0]
            k = base if base in audit else by_new.get(s["id"])
            if k is None:
                continue
            a = audit[k]
            s["audit"] = a["disposition"]
            if a["disposition"] == "unresolved":
                s["auditOutcome"] = a["outcome"]
                if a.get("lowCrest"):
                    s["untrustedCrest"] = True      # inherited crest < 0.60 m NAVD88 that no 6c strip confirmed: do not rely on it
            hit[a["disposition"]] += 1
        counts = Counter(a["disposition"] for a in audit.values())
        low = Counter(a["disposition"] for a in audit.values() if a.get("lowCrest"))
        out["crestAudit"] = {
            "format": "edges: baseline 5c edge id -> [disposition, outcome, lowCrest(1), baseCrest, newCrest, newUncertaintyM, parentSpanM]; "
                      "disposition remeasured (a 6c cap strip replaced part of the reach), non-wall (alignment reclassified, crest withdrawn), "
                      "unresolved (no qualified strip: keep the inherited estimate/open state flagged). Segments carry `audit`; unresolved inherited crests "
                      "below +0.60 m NAVD88 also carry `untrustedCrest`.",
            "total": len(audit), "dispositions": dict(sorted(counts.items())),
            "belowPoint60": dict(sorted(low.items())),
            "segmentsTagged": dict(sorted(hit.items())),
            "untrustedLowCrestEdges": sorted(k for k, a in audit.items() if a["disposition"] == "unresolved" and a.get("lowCrest")),
            "reclassifiedNonWall": sorted(k for k, a in audit.items() if a["disposition"] == "non-wall"),
            "edges": {k: [a["disposition"], a["outcome"], 1 if a.get("lowCrest") else None, a.get("baseCrest"), a.get("newCrest"),
                          a.get("uncertaintyM"), a.get("parentSpanM")] for k, a in sorted(audit.items())},
            "note": "Audit 2026-12-11 of every open hard-wall reach, every +-0.45 m estimate and every inherited crest below 0.60 m NAVD88 (990 reaches). #1343 should not trust unresolved low crests or the reclassified alignments.",
        }
    st = _rows(S, "water/brickell-key-permit-stations.csv", local)
    if st is not None:
        keep = []
        for r0 in st:
            r = screen.row("water/brickell-key-permit-stations.csv", r0, ["source_url"])
            if r is None:
                continue
            keep.append([r["station"], _num(r["local_x_m"], 2), _num(r["local_z_m"], 2), r["nearest_5c_edge_id"], _num(r["distance_to_5c_edge_m"], 2), r["permit_station_run"]])
        out["brickellKeyPermit"] = {
            "format": "stations: [station, x, z, nearest 5c edge id, distance to that edge m, permit run]; lateral search control only (50 rows, 0+00 and 59+46 repeat the same point)",
            "stations": keep,
            "frame": "published as NAD83 / Florida East US survey feet (CRS interpreted by Codex), moved to the packet frame; edge joins 0.01-4.30 m",
            "proposedCapM": round(6.0 * FT, 3), "proposedCapDatum": "NAVD88", "proposedCapBasis": "USACE SAJ-2025-03081 notice 2026-11-12, sheet CM-2.5 (+6.0 ft): proposed work, not an as-built crest",
            "existingAdjacentGradeM": [round(3.0 * FT, 3), round(3.6 * FT, 3)],
            "existingBulkheadM": round(4631 * FT, 2), "riprapM": round(2207 * FT, 2), "riprapWaterwardOfWallM": [round(12 * FT, 2), round(25 * FT, 2)],
            "gaps": ["existing cap elevation (blank on the typical sections)", "station table carries no crest elevation", "southern former-hotel frontage (between 28+81 and 41+96) is outside the station run"],
        }
    fish = _rows(S, "water/fisher-and-x44-control-status.csv", local)
    if fish is not None:
        ctl = []
        for r0 in fish:
            r = screen.row("water/fisher-and-x44-control-status-v4.csv", r0, ["source_url"])
            if r is None:
                continue
            val, unit = _num(r["value"], 4), r["unit"]
            m = round(val * FT, 4) if val is not None and unit == "ft" else None
            ctl.append(_compact({"marina": r["parent_marina_id"], "control": r["control"], "date": r["observed_or_published_date"],
                                 "value": val, "unit": unit or None, "valueM": m, "datum": r["datum"] or None, "kind": r["evidence_kind"],
                                 "asBuilt": _num(r["physical_as_built_value"]), "scope": r["scope"]}))
        out["controlStatus"] = {
            "format": "rows from Codex fisher-and-x44-control-status; kind published_construction_level is NOT an as-built crest (Fisher Resident Marina +6.0 ft NAVD88 = +1.8288 m, FICA 2023 inspection, a construction level only)",
            "rows": sorted(ctl, key=lambda c: (c["marina"], c["control"])),
        }
    return out


def x44_bed_stations(S, local, screen):
    rows = _rows(S, "water/x44-ramp-bed-stations.csv", local)
    if rows is None:
        return None
    st, empty = [], 0
    for r0 in rows:
        r = screen.row("water/x44-ramp-bed-stations-v4.csv", r0, ["noaa_metadata_url"])
        if r is None:
            continue
        if not r["returns"] or int(float(r["returns"])) == 0 or not r["p50_m_navd88"]:
            empty += 1
            continue
        st.append([int(r["survey_date"][:4]), int(float(r["seaward_offset_m"])), _num(r["sample_x_m"], 2), _num(r["sample_z_m"], 2), int(r["las_class"]),
                   int(float(r["returns"])), _num(r["p10_m_navd88"]), _num(r["p50_m_navd88"]), _num(r["p90_m_navd88"])])
    st.sort(key=lambda s: (s[0], s[1], s[4]))
    return {"format": "[survey year, seaward offset m from the 5c shore control (negative = landward), x, z, LAS class (2 ground, 26/40 submerged bottom), returns, p10, p50, p90 m NAVD88]",
            "stations": st, "emptyStations": empty, "verticalAllowanceM": 0.2,
            "note": "NOAA topobathy 2017-03-02 and 2018-11-30, before the approved ramp rebuild: vintage geometry only. Aperture 1.3 m along x 4.0 m across; class codes cannot tell concrete, rubble or the toe.",
            "gaps": ["current submerged ramp bed and toe", "official assigned slip, tie-up and mooring counts"]}


def ground_audit(S, local, screen, lines, out):
    """Attach the 60-record ramp grade audit as a compact summary, add the new qualified line and its stations."""
    rows = _rows(S, "ground/ramp-grade-break-audit.csv", local)
    if rows is None:
        return
    recs = []
    for r0 in rows:
        r = screen.row("ground/ramp-grade-break-audit-v4.csv", r0, ["lidar_source_url"])
        if r is None:
            continue
        recs.append(_compact({
            "id": r["prior_grade_id"], "structure": r["nbi_structure_id"], "area": r["area"], "end": r["approach_end"], "kind": r["ramp_feature_kind"],
            "disposition": r["disposition"], "x": _num(r["local_origin_x_m"], 2), "z": _num(r["local_origin_z_m"], 2),
            "deckwardX": _num(r["deckward_unit_x"], 3), "deckwardZ": _num(r["deckward_unit_z"], 3),
            "stations": int(r["profile_stations_usable"]) if r["profile_stations_usable"] else None,
            "landwardGradePct": _num(r["near_landward_grade_pct"], 2), "deckwardGradePct": _num(r["near_deckward_grade_pct"], 2),
            "pavementM": _num(r["near_line_pavement_m_navd88"], 3),
            "hingeOffsetM": _num(r["screened_hinge_offset_m"], 2), "hingeBracketM": [_num(r["screened_hinge_min_m"], 2), _num(r["screened_hinge_max_m"], 2)] if r["screened_hinge_min_m"] else None,
            "gradeBeforePct": _num(r["screened_hinge_grade_before_pct"], 2), "gradeAfterPct": _num(r["screened_hinge_grade_after_pct"], 2),
            "rmseM": _num(r["screened_hinge_rmse_m"], 4), "year": int(r["lidar_year"]) if r["lidar_year"] else None}))
    recs.sort(key=lambda x: x["id"])
    disp = {r["id"]: r["disposition"] for r in recs}
    tagged = 0
    for l in lines:
        d = disp.get(l["id"])
        if d:
            l["audit"] = d
            tagged += 1
    new_ids = []
    gj = S.get("ground/ramp-grade-breaks-additions.geojson")
    stations = {}
    srows = _rows(S, "ground/ramp-grade-profile-stations.csv", local)
    for r in srows or []:
        stations.setdefault(r["prior_grade_id"], []).append(r)
    new_stations = {}
    if gj is not None:
        for f in cs.read_json(gj, local)["features"]:
            p = screen.row("ground/ramp-grade-breaks-additions-v4.geojson", f["properties"], ["lidar_source_url"])
            if p is None:
                continue
            fid = f["id"]
            lo, hi = (p.get("station_bracket_deckward_shift_m") or [None, None])
            lines.append(_compact({
                "id": fid, "kind": "pavement_grade_change", "area": "South Miami Avenue (structure %s)" % p["nbi_structure_id"],
                "pts": [[round(x, 2), round(z, 2)] for x, z in f["geometry"]["coordinates"]], "basis": "measured", "confidence": "med",
                "historical": True, "surveyYear": p.get("survey_year"), "pavement": _num(p["pavement_m_navd88"], 3), "verticalUncertaintyM": _num(p["working_vertical_uncertainty_m"], 2),
                "landwardGradePct": _num(p["landward_grade_pct"], 3), "deckwardGradePct": _num(p["deckward_grade_pct"], 3), "fitRmseM": _num(p["fit_rmse_m"], 4),
                "longitudinalAllowanceM": _num(p["working_absolute_longitudinal_allowance_m"], 1), "longitudinalLocalUncertaintyM": _num(p["working_local_longitudinal_uncertainty_m"], 1),
                "pivotBracketM": [lo, hi] if lo is not None else None, "shiftFromInheritedM": _num(p["relative_deckward_shift_m"], 1),
                "coverageTransverseM": _num(p["coverage_transverse_m"], 1), "imageSeamDate": p.get("imagery_observed"),
                "refines": p["prior_grade_id"],
                "note": "2021 local pavement slope change plus a visible 2023 seam; sampled strip only, current stationing and vertical-curve limits open"}))
            new_ids.append(fid)
            rs = stations.get(p["prior_grade_id"], [])
            new_stations[fid] = [[int(float(s["deckward_offset_m"])), s["cross_track_band"], _num(s["p10_m_navd88"], 3), _num(s["p50_m_navd88"], 3), _num(s["p90_m_navd88"], 3),
                                  int(float(s["class_2_and_17_returns"])), 1 if s["supports_profile_fit"] == "1" else 0] for s in rs]
    out["rampAudit"] = {
        "format": "records: one per inherited ramp_start/ramp_end line (60). x, z = line midpoint (station zero), deckward unit vector (+offset toward the deck); grades % along deckward direction; "
                  "hinge fields only where a screened hinge was fitted. Only `localized_2021_pavement_grade_change` produced a new line (listed under newLines); the other 59 stay hypotheses.",
        "total": len(recs), "dispositions": dict(sorted(Counter(r["disposition"] for r in recs).items())), "linesTagged": tagged, "newLines": new_ids,
        "records": recs,
        "stations": {"format": "per new line: [deckward offset m, band left|middle|right|all, p10, p50, p90, class 2+17 returns, supportsFit 0|1]; the other 9,204 band rows are not shipped",
                     "byLine": new_stations},
        "gaps": ["current stationing and grade-break extents across the structure", "updated profiles at active construction", "as-built vertical-curve stationing"],
    }
