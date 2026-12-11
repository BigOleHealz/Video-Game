"""Codex 6c PortMiami extras for port.json (#1347, #1343 tunnel portal crests): tunnel portal headwalls, berth cap
observations, crane rail positions and the Terminal G construction state. Called from codex_water.build_port.

Packet-local metres only (x east, z south of Ocean Drive & 5th); heights m NAVD88. County-backed values are dropped via
the Screen (docs/MIAMI-ISLAND.md section 5): the operating vehicle-height limit (county tunnel page), the county status text on
berths 4-6 and 10, the county address map's crane order and wharf, and every county-backed statement in the 6c markdown.
Open values stay absent (never invented) and are listed in each table's `gaps`.
"""
from __future__ import annotations

import re
from statistics import median

import codex_sources as cs

D = "islands/dodge-island-portmiami/"
HEAD, SURF, OBS, STAT, RAIL, MD = (D + n for n in (
    "tunnel-portal-headwalls.csv", "tunnel-portal-surface-controls.csv", "berth-cap-observations.csv",
    "berth-cap-status.csv", "crane-rail-positions.csv", "port-construction-cargo-and-ships.md"))

FAMILIES = {
    "copernicus-sentinel2": ("Contains modified Copernicus Sentinel data 2026 (ESA Sentinel-2 L2A, via Microsoft Planetary Computer)",
                             "Copernicus Sentinel data licence (free, attribution required)", "https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2"),
}
USED = ["noaa-lidar-2021", "noaa-imagery-2023", "usda-naip", "osm", "operators", "port-builders", "fdot-d6", "i395-project", "copernicus-sentinel2"]

# Island frames (6c method note tunnel-portal-headwalls-v4.md): origin (x, z) and unit axes in the packet-local frame
ISLAND_FRAME = {"watson": {"origin": [-4416.5, -1195.0], "across": [0.9, -0.435], "outward": [-0.435, -0.9]},
                "dodge": {"origin": [-4115.5, -52.5], "across": [0.486, -0.874], "outward": [0.874, 0.486]}}
SURFACE = {"headwall top plateau": "cap", "flanking through carriageway at same nominal portal station": "grade",
           "exposed depressed approach paving just outside front face": "ramp", "exterior ramp plane regression support": "fit",
           "lower detached-from-cap roof patch": "support"}
# Terminal G: what each dated Sentinel-2 scene shows over the construction envelope (Codex's reading, 6c md; codes only)
S2_READING = {"20261021": "darker-rectangles", "20261205": "bright-surface-over-much-of-envelope", "20261207": "bright-surface-over-much-of-envelope", "20261210": "cloud-over-site"}
TG_MEASURES = {"Installed terminal floors": "terminalFloors", "Installed new garage levels": "garageLevels", "Active construction cranes": "siteCranes",
               "Enclosure": "enclosure", "Installed top above adjacent grade or NAVD88": "topHeight"}


def _k(v, nd=3):
    """number or None, trailing precision as given by the CSV"""
    if v is None or str(v).strip() == "":
        return None
    f = round(float(v), nd)
    return int(f) if f == int(f) and nd == 0 else f


def _rows(S, name, local, fname, primary, backs):
    src = S.get(name)
    return src, [] if src is None else cs.read_csv(src, local)


def tunnel_portals(S, local, screen):
    hsrc, hrows = _rows(S, HEAD, local, "", None, None)
    ssrc, srows = _rows(S, SURF, local, "", None, None)
    if hsrc is None:
        return None
    fn = hsrc.path.rsplit("/", 1)[-1]
    sectors = []
    for r in hrows:
        r = screen.row(fn, r, [], {"vehicle_limit_source_url": ["operating_vehicle_height_limit_m"]})
        if r is None:
            continue
        sectors.append({
            "id": r["control_id"], "feature": r["related_5c_feature_id"], "island": r["island"], "sector": r["cap_sector"],
            "faceStationM": _k(r["estimated_face_station_outward_m"], 1),
            "capNavd88": _k(r["headwall_top_p50_m_navd88"]),                     # headwall top plateau, P50
            "flankingGradeNavd88": _k(r["flanking_at_grade_p50_m_navd88"]),      # reference 1: paved through lanes at the same cross-section
            "capAboveGradeM": _k(r["headwall_top_above_flanking_grade_m"], 2),
            "rampNavd88": _k(r["exposed_ramp_p50_m_navd88"]),                    # reference 2: exposed depressed paving just outside the face
            "rampAtFaceNavd88": _k(r["ramp_plane_inferred_at_face_m_navd88"]),   # reference 3: fitted ramp plane evaluated at the face
            "capAboveRampAtFaceM": _k(r["headwall_top_above_inferred_ramp_at_face_m"], 2),
            "supportRoofNavd88": _k(r["lower_support_roof_p50_m_navd88"]),       # lower detached support-building roof, P50
            "rampGradePct": _k(r["ramp_longitudinal_grade_percent"], 2), "rampFitP95AbsM": _k(r["ramp_plane_residual_p95_abs_m"]),
            "uncertaintyM": _k(r["working_grade_relative_uncertainty_m"], 2),
            "headerUndersideNavd88": _k(r["opening_header_underside_m_navd88"]),   # blank in 6c: open
            "osmWays": [int(w) for w in r["inherited_osm_reference_way_ids"].split("|") if w],
        })
        sectors[-1] = {k: v for k, v in sectors[-1].items() if v is not None and v != []}
    sectors.sort(key=lambda s: s["id"])
    patches = []
    sn = ssrc.path.rsplit("/", 1)[-1] if ssrc else ""
    for r in srows:
        r = screen.row(sn, r, [], None)
        if r is None:
            continue
        patches.append([r["sample_id"], SURFACE.get(r["surface"], r["surface"]), int(r["las_class"]), _k(r["center_local_x_m"], 2), _k(r["center_local_z_m"], 2),
                        _k(r["p05_m_navd88"]), _k(r["p50_m_navd88"]), _k(r["p95_m_navd88"]), int(r["distinct_xyz_count"])])
    patches.sort(key=lambda p: p[0])
    gaps = []
    if all("headerUndersideNavd88" not in s for s in sectors):
        gaps.append("opening header underside (m NAVD88) and cut-and-cover transition dimensions are open")
    gaps.append("operating vehicle-height limit is published on a county page: not shipped")
    gaps.append("heights are 2021 LiDAR plus 2025 imagery (+-0.35 m working); current opening-header details unverified")
    return {
        "format": "sectors: one record per cap sector. capAboveGradeM = capNavd88 - flankingGradeNavd88 (the exterior height to use); "
                  "the relief to the ramp floor at the face is capAboveRampAtFaceM. patches: [id, kind cap|grade|ramp|fit|support, LAS class, centre x, centre z (local m), p05, p50, p95 m NAVD88, distinct XYZ count]",
        "frame": ISLAND_FRAME, "sectors": sectors, "patches": patches, "gaps": gaps}


def berth_caps(S, local, screen):
    ssrc, srows = _rows(S, STAT, local, "", None, None)
    osrc, orows = _rows(S, OBS, local, "", None, None)
    if ssrc is None:
        return None
    sn = ssrc.path.rsplit("/", 1)[-1]
    stations: dict[int, list] = {}
    on = osrc.path.rsplit("/", 1)[-1] if osrc else ""
    for r in orows:
        r = screen.row(on, r, [], {"imagery_source_url": []})
        if r is None:
            continue
        stations.setdefault(int(r["berth"]), []).append([int(r["station_m"]), _k(r["local_x_m"], 2), _k(r["local_z_m"], 2), _k(r["edge_offset_from_chord_m"], 2),
                                                         int(r["class_2_returns"]), _k(r["p10_m_navd88"]), _k(r["p50_m_navd88"]), _k(r["p90_m_navd88"]), r["status"]])
    berths = []
    for r in srows:
        # project_source_url is a county page for berths 4-6 and 10: it and the status text it alone backs are dropped
        r = screen.row(sn, r, [], {"project_source_url": ["status"]})
        if r is None:
            continue
        b = int(r["berth"])
        st = sorted(stations.get(b, []))
        kept = [s for s in st if s[8] == "historical-cap-area"]
        rec = {"berth": b, "feature": r["parent_5c_id"], "proxyNavd88": _k(r["historical_5c_proxy_m_navd88"], 2), "proxyKind": r["historical_5c_proxy_kind"],
               "capStations": _k(r["historical_edge_stations"], 0), "capStationMedianMinNavd88": _k(r["historical_station_median_min_m_navd88"]),
               "capP50Navd88": _k(r["historical_station_median_p50_m_navd88"]), "capStationMedianMaxNavd88": _k(r["historical_station_median_max_m_navd88"]),
               "uncertaintyM": _k(r["historical_edge_working_uncertainty_m"], 2),
               "physicalCapDec2026Navd88": _k(r["dec_2026_physical_cap_m_navd88"]),
               "status": r.get("status"),
               "cap": "stations-2021" if kept else "none", "physicalCapOpen": True, "stationsTested": len(st), "stationsKept": len(kept),
               "stations": st}
        if "status" not in r:   # county-backed text dropped: say it from the data
            rec["status"] = "2021 cap-area stations; modern as-built unverified" if kept else "no 2021 cap-area stations; 2021 ground predates the berth works; installed cap unverified"
            rec["statusDerived"] = True
        berths.append({k: v for k, v in rec.items() if v is not None})
    berths.sort(key=lambda b: b["berth"])
    # cross-check the status medians against the stations (the CSV states them separately)
    for b in berths:
        kept = [s[6] for s in b["stations"] if s[8] == "historical-cap-area"]
        if kept and b.get("capP50Navd88") is not None:
            b["capP50FromStations"] = round(median(kept), 3)
    return {
        "format": "stations (15 m along the chord from the first to the last 5c vertex): [station m, x, z local m (aperture centre), lip offset landward of the chord m, class-2 returns, p10, p50, p90 m NAVD88 (only where the "
                  "station passed the screen), status]. A kept station (historical-cap-area) has >= 6 class-2 returns, p10-p90 <= 0.35 m and median >= 1.2 m NAVD88; others are sparse-class-2 | heterogeneous-returns | below-quay-surface | visibly-obscured and carry no value. "
                  "capP50Navd88 is the median of the station medians; proxyNavd88 is the 5c inland apron / pre-project ground median, context only.",
        "berths": berths,
        "gaps": ["physicalCapDec2026Navd88 is open for every berth: no published as-built elevation for the new bulkheads (4-6), Terminal AA (8-9) or the planned berth 10 was verified",
                 "2021 cap-area stations predate the north bulkhead replacement; berths 8-10 have no cap-area stations (proxy = 2021 pre-project ground)",
                 "horizontal placement from the 2023 orthophoto is about +-1 m; vertical +-0.35 m working; local high points, seams and fender attachments unsurveyed",
                 "county project records cited for berths 4-6 and 10 context: not shipped"]}


def crane_rails(S, local, screen):
    src, rows = _rows(S, RAIL, local, "", None, None)
    if src is None:
        return None
    fn = src.path.rsplit("/", 1)[-1]
    # map_source_url is the county address map: its rail order, wharf, revision and the agreement flag are dropped with it
    backs = {"map_source_url": ["map_rail_rank_west_to_east", "map_wharf", "map_revision_date", "wharf_source_agreement"]}
    cranes, pts = [], []
    for r in rows:
        r = screen.row(fn, r, [], backs)
        if r is None:
            continue
        cranes.append({k: v for k, v in {"id": r["operating_id"], "wharf": r["operator_wharf"] or None, "status": r["operator_status"] or None,
                                         "checked": r["operator_checked_date"] or None}.items() if v})
        if r["candidate_local_x_m"]:
            pts.append({"id": r["candidate_2025_observation_id"], "x": _k(r["candidate_local_x_m"], 1), "z": _k(r["candidate_local_z_m"], 1),
                        "wharf": r["operator_wharf"], "match": r["georeferenced_match_state"], "date": r["observation_date"]})
    cranes.sort(key=lambda c: (c.get("wharf", ""), c["id"]))
    pts.sort(key=lambda p: p["x"])
    w6 = sorted(c["id"] for c in cranes if c.get("wharf") == "W6")
    for p in pts:
        p["candidates"] = w6   # unordered: the west-to-east ID sequence was read from the county map and is not shipped
    return {"format": "cranes: operator wharf and status (Crane Management, checked 2026-12-11). rails: the 2025 NAIP rail positions that Codex joined to W6 (west to east by x); "
                      "`match` inferred_same_w6_rail_sequence = joined to the three W6 operating ids by rail sequence only",
            "cranes": cranes, "rails": pts,
            "gaps": ["west-to-east rail order and the diagram wharves come from the county address map: dropped, so the three W6 positions carry the candidate set C4/C5/C6 unordered",
                     "the other ten 2025 rail positions are unmatched to ids (asset numbers unreadable); December positions need a dated sharp view or an asset position log",
                     "operator and diagram disagree on C9 and C14 wharves: the operator assignment is the one shipped"]}


def terminal_g(S, local, screen):
    src = S.get(MD)
    if src is None:
        return None
    t = src.text(local)
    fn = src.path.rsplit("/", 1)[-1]
    urls = re.findall(r"\]\((https?://[^)\s]+)\)", t)
    for u in urls:
        if cs.is_county(u):
            screen.stats[fn]["fields_dropped"] += 1       # county links in the markdown (and the facts they back) are not read
    sec = t.split("## Post-June container storage")[0]
    dates = sorted(set(re.findall(r"sentinel-2-l2a/items/S2[ABC]_MSIL2A_(\d{8})T", sec)))
    scenes = [{"date": f"{d[:4]}-{d[4:6]}-{d[6:]}", "reading": S2_READING.get(d, "unclassified")} for d in dates]
    measures = {}
    for line in sec.splitlines():
        m = re.match(r"\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$", line)
        if m and m.group(1) in TG_MEASURES:
            measures[TG_MEASURES[m.group(1)]] = "unknown" if m.group(2).startswith("Unknown") else "plausible-unverified"
    fdot = "2026-11-22" if "November 22 FDOT aerial" in sec else None
    return {"asOf": "2026-12-11", "sentinel2": scenes, "fdotAerial": ({"date": fdot, "reading": "haze-and-foreground-obscure-site"} if fdot else None),
            "measures": measures,
            "sceneNote": "10 m pixels cannot resolve cover type, glazing, slab edges, booms or roof equipment; a roof or deck over part of the envelope is plausible, walls and final roofing unverified",
            "gaps": ["floors, garage levels, active cranes, enclosure and top height at December 2026 are unverified (design levels and the completion target come from county documents: not shipped)"]}


def build_port_6c(S, local, screen, gen):
    """The extra port.json keys; `terminalG` is merged into the existing stage record by the caller."""
    out = {}
    for key, fn in (("tunnelPortals", tunnel_portals), ("berthCaps", berth_caps), ("craneRails", crane_rails)):
        v = fn(S, local, screen)
        if v is not None:
            out[key] = v
    tg = terminal_g(S, local, screen)
    if tg is not None:
        out["terminalG"] = {"observed": {k: v for k, v in tg.items() if v is not None}}
    return out
