"""Codex 6c bridge datasets -> extra tables in assets/miami/water/bridges.json (#1339/#1449).

Called from codex_water.build_bridges (lazy import) with the bridges dict before it is written. Everything is
packet-local metres (x east, z south of Ocean Drive & 5th) or metres NAVD88; absent means unknown/open.
County rule: rows pass through Screen.row on their source columns. Rickenbacker West's drawing-span table cites the
county's rehabilitation drawings (miamidade.gov), so all 26 rows are dropped and counted; only a withheld note ships.
FDOT (fdotmiamidade.com) is a state agency: the Venetian fixed-span drawings are kept.
"""
from __future__ import annotations

import re

import codex_sources as cs


def _w():
    import codex_water as w  # lazy: codex_water imports this module's caller, not this module at load time
    return w


def _opt(S, name):
    return S.get(name)


def _rows(S, name, local):
    return cs.read_csv(S[name], local) if name in S else []


def _split(v):
    return [x for x in (v or "").split("|") if x]


def build_bridges_6c(S, local, screen, gen, out):
    w = _w()
    num, compact, text, intval = w.num, w.compact, w.text, w.intval
    byNbi = {n: b["id"] for b in out["bridges"] for n in b.get("nbi", [])}
    gaps, used = [], []

    # ---- interstate deck controls: LiDAR class 17 deck at the NBI point, 2021 (m NAVD88)
    fn = "crossings/interstate-deck-controls.csv"
    decks = {}
    if fn in S:
        for r0 in _rows(S, fn, local):
            r = screen.row(fn, r0, ["lidar_source_url", "position_source_url", "imagery_source_url"])
            if r is None:
                continue
            decks[r["nbi_id"]] = compact({
                "nbi": r["nbi_id"], "name": r["bridge_name"], "route": text(r.get("inventory_carried_route")),
                "builtYear": intval(r.get("nbi_year_built")), "bridgeId": byNbi.get(r["nbi_id"]),
                "x": num(r.get("local_x_m"), 2), "z": num(r.get("local_z_m"), 2), "radiusM": num(r.get("point_radius_m"), 1),
                "points": intval(r.get("distinct_xyz_count")),
                "deckP05": num(r.get("deck_p05_m_navd88"), 3), "deckMedian": num(r.get("deck_p50_m_navd88"), 3),
                "deckP95": num(r.get("deck_p95_m_navd88"), 3), "surveyYear": intval(r.get("survey_year")),
                "check": text(r.get("position_check")), "note": text(r.get("scope")),
            })
        used += ["noaa-lidar", "fhwa-nbi"]

    # ---- soffit observations: marine chart openings (absolute) and BH13 road clearances (relative only)
    fn = "crossings/interstate-soffit-observations.csv"
    marine, road = [], {}
    if fn in S:
        for r0 in _rows(S, fn, local):
            r = screen.row(fn, r0, ["source_url"], {"datum_url": []})
            if r is None:
                continue
            ids = _split(r.get("nbi_ids"))
            rec = compact({
                "id": r["observation_id"], "nbi": ids, "source": text(r.get("source_identifier")), "sourceDate": text(r.get("source_date")),
                "scope": text(r.get("scope")), "verticalValue": num(r.get("vertical_value"), 2), "horizontalValue": num(r.get("horizontal_value"), 2),
                "unit": text(r.get("source_unit")), "reference": text(r.get("vertical_reference")),
                "mhwNavd88": num(r.get("mhw_m_navd88"), 3), "soffitNavd88": num(r.get("soffit_m_navd88"), 3),
                "interpretation": text(r.get("interpretation")),
            })
            if rec.get("soffitNavd88") is not None:
                marine.append(rec)
            elif "BH13" in (r.get("source_identifier") or ""):
                for n in ids:
                    d = decks.get(n)
                    if d is not None:
                        d.setdefault("roadClearanceFt", []).append(rec["verticalValue"])
                road[r["observation_id"]] = rec
            else:   # inventory marine/horizontal values with no absolute soffit
                for n in ids:
                    if n in decks:
                        decks[n].setdefault("navClearanceInventoryFt", [rec.get("verticalValue"), rec.get("horizontalValue")])
                road[r["observation_id"]] = rec
        used += ["noaa-enc", "noaa-coast-pilot", "noaa-coops"]
        gaps.append("Interstate road underclearances (BH13) are relative; controlling grade and low-member point unresolved, so no absolute road soffit ships")
        gaps.append("I-95 and SR 836 Miami River chart soffits carry a transferred Miamarina MHW (+0.060 m) with no stated uncertainty; modern SR 836 upper deck not covered")
    out["interstate"] = sorted(decks.values(), key=lambda d: d["nbi"])
    out["interstateMarineSoffits"] = sorted(marine, key=lambda d: d["id"])
    out["interstateRoadObservations"] = len(road)

    # ---- Signature Bridge inventory / status: finished clearance stays open
    fn = "crossings/signature-bridge-inventory.csv"
    sig = []
    if fn in S:
        corridor = {"870373", "870575", "871199", "871207", "871208"}
        for r0 in _rows(S, fn, local):
            r = screen.row(fn, r0, ["source_url"])
            if r is None:
                continue
            nid = r.get("nbi_id") or ""
            sig.append(compact({
                "binding": r["binding"], "nbi": text(nid), "builtYear": intval(r.get("nbi_year_built")), "nbiName": text(r.get("nbi_bridge_name")),
                "under": _split(r.get("below_highway_features").replace(" | ", "|")) if r.get("below_highway_features") else None,
                "lat": num(r.get("nbi_latitude_deg"), 6), "lon": num(r.get("nbi_longitude_deg"), 6),
                "roadClearanceFt": num(r.get("nbi_bh13_ft_as_published"), 1), "note": text(r.get("notes")),
                "bridgeId": "i-395-signature-bridge" if (nid in corridor or not nid) else None,
            }))
        out["signatureInventory"] = {
            "status": "arch bridge under construction (owner update 2026-12-09); wider programme forecast late 2029",
            "finishedClearanceM": None, "finishedSoffitNavd88": None, "structureIds": None,
            "designMinimumM": {"eastOfFec": 7.62, "westOfFec": 5.791, "basis": "5c RFP design requirement, not as-built"},
            "records": sig,
        }
        gaps.append("Signature Bridge: finished structure ids, controlling low-member clearance and NAVD88 soffit open; inventory records only bound the identification")
        used.append("i395-project")

    # ---- Venetian fixed spans (FDOT archive drawings): drawing-relative, per span
    fn = "crossings/venetian-fixed-drawing-spans.csv"
    ven: dict[str, dict] = {}
    if fn in S:
        n_in = 0
        for r0 in _rows(S, fn, local):
            r = screen.row(fn, r0, ["source_url"])
            if r is None:
                continue
            n_in += 1
            bid = byNbi.get(r["nbi_id"]) or f"venetian-causeway-{r['bridge_number']}"
            b = ven.setdefault(bid, {"nbi": r["nbi_id"], "bridgeNumber": intval(r["bridge_number"]), "family": r["drawing_family"], "spans": []})
            rel = "relative" in (r.get("basis") or "")
            b["spans"].append(compact({
                "span": intval(r["span_from_drawing_left"]), "lengthM": num(r.get("nominal_span_length_m"), 3),
                "midClearanceAboveMhwM": num(r.get("side_midspan_clearance_m_above_drawn_mhw"), 3),
                "lowestClearanceAboveMhwM": num(r.get("side_lowest_sample_clearance_m_above_drawn_mhw"), 3),
                "lowestAtFraction": num(r.get("position_of_lowest_sample_fraction"), 2),
                "midToLowestDropM": num(r.get("side_mid_to_lowest_sample_drop_m"), 3),
                "traceAllowanceM": num(r.get("working_trace_allowance_m"), 2),
                "fullWidthMinM": num(r.get("verified_full_width_min_clearance_m"), 3),
            }))
            b["basis"] = "relative beam drop only (no MHW line)" if rel else "side profile read against labelled MHW/MLW lines"
        for b in ven.values():
            b["spans"].sort(key=lambda s: s["span"])
        out["venetianFixedSpans"] = {
            "datum": "metres above the drawing's own MHW line (not NAVD88); permit MHW transfer is +0.061 m NAVD88 but is not applied",
            "note": "exterior girder profile at 2-98% of each drawn span; shoulder minima lie near supports, a drawing interval is not a channel width; across-deck and utility minima open; 5c middle-span 1.346 m stays separate",
            "bridges": {k: ven[k] for k in sorted(ven)},
        }
        gaps.append("Venetian fixed spans: full-width, in-water and utility minima open; spans of bridges 9 and 11 give relative drop only")
        used.append("fdot-d6")

    # ---- Rickenbacker West: county drawing basis -> withheld
    fn = "crossings/rickenbacker-west-drawing-spans.csv"
    if fn in S:
        kept = [x for x in (screen.row(fn, r0, ["source_url"]) for r0 in _rows(S, fn, local)) if x]
        out["rickenbackerWestSpans"] = {"nbi": ["874541", "874542"], "spansShipped": len(kept),
                                       "withheld": "drawing-span table (26 spans) is traced from county rehabilitation drawings: no values shipped (docs/MIAMI-ISLAND.md section 5)"}
        gaps.append("Rickenbacker West: 26-span drawing profile withheld (county drawing basis); width and full-width minimum also open")

    # ---- Virginia Key datum crosswalk
    fn = "water/virginia-key-datum-uses.csv"
    cross = []
    if fn in S:
        for r0 in _rows(S, fn, local):
            r = screen.row(fn, r0, [], {"source_url": []})
            if r is None:
                continue
            m = r.get("mhw_m_navd88") or ""
            cross.append(compact({
                "scope": r["scope"], "station": text(r.get("station_id")), "epoch": text(r.get("tidal_epoch")), "artifact": r["artifact"],
                "field": r["field"], "calc": text(r.get("row_scope_or_calculation")),
                "mhwNavd88": num(m, 3) if re.fullmatch(r"[+-]?\d+(\.\d+)?", m) else None,
                "disposition": r["disposition"],
            }))
        out["datumCrosswalk"] = {"canonicalMhwNavd88": 0.047, "station": "8723214", "epoch": "1983-2001",
                                 "note": "Venetian rows use the permit's +0.061 m; downtown and Miami River rows use Miamarina 8723165 (+0.060 m); Miami Beach 8723170 +0.077 m",
                                 "uses": cross}
        used.append("noaa-coops")

    out["gaps"] = list(out["gaps"]) + gaps
    out["sourceFamilies"] = sorted(set(out["sourceFamilies"]) | set(used))
    return out
