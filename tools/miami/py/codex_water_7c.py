"""Codex 7c deltas -> assets/miami/water/delta-7c.json (#1343 crest steps, #1347 port, X44 permit, Terminal G).

Everything is packet-local metres (x east, z south of the packet origin) or metres NAVD88; absent means open.
The 7c files are DELTAS over 6c: this table sits beside seawalls.json/port.json and is joined on `baseline_edge_id`
(`ingest_effect`: measured rows add a crest step, audit_only rows record a review that found nothing).
County rule: a row with a county marker in any cell is dropped and counted (codex_sources.reject_county); the 7c
berth, Terminal G, crane and vessel sheets cite county agenda PDFs, so most of those rows are dropped, never shipped.
"""
from __future__ import annotations

import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

import codex_sources as cs
from frame import ROOT

OUT = ROOT / "assets" / "miami" / "water" / "delta-7c.json"


def _f(v):
    try:
        return round(float(v), 4) if v not in ("", None) else None
    except ValueError:
        return None


def _trace(s):
    try:
        return [[round(float(x), 2), round(float(z), 2)] for x, z in json.loads(s or "[]")]
    except (ValueError, TypeError):
        return []


def _rows(S, name, local):
    return cs.read_csv(S[name], local) if name in S else []


def build(S, local=None):
    dropped = Counter()
    clean = {}
    for name in sorted(n for n in S if S[n].handoff == "handoff-7c" and n.endswith(".csv")):
        keep, drop = cs.reject_county(cs.read_csv(S[name], local))
        clean[name] = keep
        if drop:
            dropped[name] = len(drop)
    steps = clean.get("water/seawall-crest-steps-delta.csv", [])
    measured, outcome = [], Counter()
    for r in steps:
        outcome[r["status"]] += 1
        if r["status"] == "measured":
            measured.append({
                "edge": r["baseline_edge_id"], "area": r["area"], "crestM": _f(r["crest_m_navd88"]), "p05M": _f(r["crest_p05_m_navd88"]),
                "p95M": _f(r["crest_p95_m_navd88"]), "allowanceM": _f(r["working_vertical_allowance_m"]),
                "parentStartM": _f(r["parent_start_m"]), "parentEndM": _f(r["parent_end_m"]), "lengthM": _f(r["supported_parent_length_m"]),
                "capOffsetM": _f(r["cap_offset_m"]), "trace": _trace(r["trace_local_xz"]), "method": r["method"]})
    low = [{"edge": r["baseline_edge_id"], "area": r["area"], "status": r["status"], "reason": r["reason"]}
           for r in clean.get("water/seawall-low-reaches-delta.csv", [])]
    cov = [{k: (_f(v) if k not in ("row_mode", "area") else v) for k, v in r.items() if k != "row_mode"}
           for r in clean.get("water/seawall-crest-coverage-delta.csv", [])]
    x44 = [{"control": r["control"], "status": r["evidence_status"], "sourceDate": r["source_date"], "value": _f(r["documented_value"]),
            "unit": r["documented_unit"], "datum": r["datum"], "valueM": _f(r["documented_m_navd88"]), "scope": r["scope"], "source": r["source_url"]}
           for r in clean.get("water/fisher-x44-permit-evidence-delta.csv", [])]
    caps = [{"berth": r["berth"], "id": r["parent_5c_id"], "status": r["status"], "kind": r["as_built_or_construction"],
             "high": _f(r["published_cap_value"]), "low": _f(r["published_cap_low_value"]), "unit": r["published_cap_unit"],
             "datum": r["published_cap_datum"] or "unstated", "capNavd88M": _f(r["cap_m_navd88"]), "source": r["source_url"], "evidence": r["evidence"]}
            for r in clean.get("islands/dodge-island-portmiami/berth-cap-evidence-delta.csv", [])]
    tg = [{"id": r["feature_id"], "attribute": r["attribute"], "status": r["status"], "value": _f(r["published_design_value"]), "units": r["units"],
           "date": r["source_date"], "source": r["source_url"]} for r in clean.get("islands/dodge-island-portmiami/terminal-g-progress-delta.csv", [])]
    cranes = [{"id": r["operating_id"], "status": r["status"], "x": _f(r["local_x_m"]), "z": _f(r["local_z_m"]), "wharf": r["operator_wharf"]}
              for r in clean.get("islands/dodge-island-portmiami/crane-coordinate-joins-delta.csv", [])]
    air = [{"vessel": r["representative_vessel"], "terminals": r["terminal_ids"], "status": r["status"], "airDraftM": _f(r["published_air_draft_m"])}
           for r in clean.get("islands/dodge-island-portmiami/vessel-air-draft-delta.csv", [])]
    cargo = None
    g = "islands/dodge-island-portmiami/cargo-occupied-rows-delta.geojson"
    if g in S:
        cargo = cs.read_json(S[g], local)
        cargo = {"area": cargo["metadata"].get("area"), "scope": cargo["metadata"].get("scope"),
                 "features": [{"id": f["id"], "geometry": f["geometry"], "props": {k: v for k, v in f.get("properties", {}).items() if "url" not in k}}
                              for f in cargo["features"]]}
    ref = S["water/seawall-crest-steps-delta.csv"].ref
    sha = subprocess.run(["git", "rev-parse", "--short=10", ref], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    return {"generated": f"tools/miami/py/codex_water_7c.py from {ref.removeprefix('origin/')}@{sha}", "frame": "packet-local metres, x east, z south",
            "crestSteps": {"measured": measured, "outcomes": dict(outcome), "allowanceNote": "working vertical allowance per row (about 0.35 m)"},
            "crestCoverage": cov, "lowReaches": low, "x44Permit": x44, "berthCaps": caps, "terminalG": tg, "cranes": cranes,
            "vesselAirDraft": air, "sourceFamilies": ["noaa-lidar-2021", "noaa-imagery-2023", "usda-naip", "port-builders", "fisher-island-inspection", "operators"], "cargoOccupiedRows": cargo, "countyDropped": dict(dropped)}


def main(local=None):
    S = cs.resolve("c")
    doc = build(S, local)
    OUT.write_text(json.dumps(doc, separators=(",", ":"), sort_keys=True) + "\n")
    print("measured steps", len(doc["crestSteps"]["measured"]), doc["crestSteps"]["outcomes"], "county dropped", doc["countyDropped"])
    print("berth caps", len(doc["berthCaps"]), "terminalG", len(doc["terminalG"]), "x44", len(doc["x44Permit"]), "cargo", bool(doc["cargoOccupiedRows"]))
    return doc


if __name__ == "__main__":
    main()
