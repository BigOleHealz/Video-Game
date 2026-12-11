"""Codex 6c bathymetry west extension -> assets/miami/water/bathymetry-west.bin + .json (#1344).

132 columns of 10 m cells immediately west of the 4c grid (same rows, same cell alignment, no overlap), covering the
Miami River reach and three reviewed marina areas (River Cove, Hurricane Cove, River Landing). Coordinates are packet-local
metres (x east, z south of Ocean Drive & 5th); no world fields are written.

bathymetry-west.bin is a cropped stack of planes, row-major north->south, west->east, all the same cols x rows:
  plane 0  Int16 LE centimetres NAVD88, survey-supported bed (band 1); -32768 = no survey-supported value
  plane 1  Int16 LE centimetres NAVD88, NOAA BlueTopo model-only candidate (band 4); -32768 = none
  plane 2  Uint8 source code (band 2): 0 none, 1 USACE 26-253 (2026), 2 USACE 23-191 (2023), 3-5 BlueTopo cells from the
           2026/2023/2020 USACE surveys; model-only cells carry 0 here and a value in plane 1
  plane 3  Uint16 LE working uncertainty, centimetres (band 3 for survey cells, band 5 for model-only cells), 0 = none
"""
from __future__ import annotations

import hashlib
import struct
import zlib

import numpy as np

import codex_sources as cs

TIF = "water/bathymetry-west-10m.tif"
COVERAGE = "water/bathymetry-west-coverage.csv"
AREAS = "water/bathymetry-west-marina-areas.geojson"
CONTROLS = "water/hurricane-cove-historic-contour-controls.csv"
NODATA_RAW = -9999.0
NODATA_I16 = -32768
_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8, 16: 8}
_TYPES = {1: "B", 2: "s", 3: "H", 4: "I", 5: "II", 12: "d", 16: "Q"}


def read_multiband(data: bytes):
    """Tiled classic TIFF, planar-separate (PlanarConfiguration 2), deflate, predictor 1/3, float32 or int. -> (bands, meta)."""
    assert data[:2] == b"II" and struct.unpack("<H", data[2:4])[0] == 42
    off = struct.unpack("<I", data[4:8])[0]
    n = struct.unpack("<H", data[off:off + 2])[0]
    tags = {}
    for i in range(n):
        e = off + 2 + 12 * i
        tag, typ, cnt = struct.unpack("<HHI", data[e:e + 8])
        size = _SIZES[typ] * cnt
        raw = data[e + 8:e + 8 + size] if size <= 4 else data[struct.unpack("<I", data[e + 8:e + 12])[0]:][:size]
        if typ == 2:
            tags[tag] = raw.rstrip(b"\0").decode("latin-1")
        elif typ == 5:
            v = struct.unpack("<" + "I" * (2 * cnt), raw)
            tags[tag] = tuple(v[i] / v[i + 1] for i in range(0, len(v), 2))
        else:
            v = struct.unpack("<" + _TYPES[typ] * cnt, raw)
            tags[tag] = v if cnt > 1 else v[0]
    W, H, nb = tags[256], tags[257], tags[277]
    bits = tags[258][0] if isinstance(tags[258], tuple) else tags[258]
    fmt = tags[339][0] if isinstance(tags[339], tuple) else tags.get(339, 1)
    assert tags[284] == 2 and tags[259] in (8, 32946) and tags.get(317, 1) in (1, 3)
    dt = np.dtype({1: "u", 2: "i", 3: "f"}[fmt] + str(bits // 8)).newbyteorder("<")
    tw, th = tags[322], tags[323]
    offs, cnts = tags[324], tags[325]
    across, down = (W + tw - 1) // tw, (H + th - 1) // th
    bps = bits // 8
    out = np.empty((nb, H, W), dtype=dt.newbyteorder("="))
    for k, (o, c) in enumerate(zip(offs, cnts)):
        b, t = divmod(k, across * down)
        buf = zlib.decompress(data[o:o + c])
        if tags.get(317, 1) == 3:
            a = np.frombuffer(buf, np.uint8)[: th * tw * bps].reshape(th, tw * bps)
            a = np.cumsum(a, axis=1, dtype=np.uint8).reshape(th, bps, tw).transpose(0, 2, 1)
            tile = np.ascontiguousarray(a).view(">" + dt.kind + str(bps)).reshape(th, tw)
        else:
            tile = np.frombuffer(buf, dt)[: th * tw].reshape(th, tw)
        r0, c0 = (t // across) * th, (t % across) * tw
        r1, c1 = min(r0 + th, H), min(c0 + tw, W)
        out[b, r0:r1, c0:c1] = tile[: r1 - r0, : c1 - c0]
    tp, sc = tags[33922], tags[33550]
    return out, {"width": W, "height": H, "bands": nb, "origin_e": tp[3], "origin_n": tp[4], "cell_x": sc[0], "cell_y": sc[1]}


def _pip(x, z, ring):
    inside = False
    for (x1, z1), (x2, z2) in zip(ring, ring[1:] + ring[:1]):
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            inside = not inside
    return inside


def build_bathywest(S, local, screen, gen, out_dir=None, write_json=None):
    """Write bathymetry-west.bin/.json. `write_json(name, obj)` is codex_water.write_json; out_dir defaults to its OUT_DIR."""
    import codex_water as cw
    out_dir = out_dir or cw.OUT_DIR
    write_json = write_json or cw.write_json
    raw = S[TIF].read_bytes(local)
    bands, m = read_multiband(raw)
    cell = float(m["cell_x"])
    assert cell == 10.0 and m["cell_y"] == 10.0 and m["bands"] == 5
    b1, b2, b3, b4, b5 = bands
    surv, model = b1 != NODATA_RAW, b4 != NODATA_RAW
    any_ = surv | model
    r = np.where(any_.any(axis=1))[0]
    c = np.where(any_.any(axis=0))[0]
    r0, r1, c0, c1 = int(r[0]), int(r[-1]) + 1, int(c[0]), int(c[-1]) + 1
    sl = (slice(r0, r1), slice(c0, c1))
    sv, md = surv[sl], model[sl]
    p0 = np.where(sv, np.round(b1[sl].astype(np.float64) * 100), NODATA_I16).astype("<i2")
    p1 = np.where(md, np.round(b4[sl].astype(np.float64) * 100), NODATA_I16).astype("<i2")
    p2 = np.where(sv, b2[sl], 0).astype(np.uint8)
    p3 = np.where(sv, np.round(b3[sl].astype(np.float64) * 100), np.where(md, np.round(b5[sl].astype(np.float64) * 100), 0)).astype("<u2")
    blob = p0.tobytes() + p1.tobytes() + p2.tobytes() + p3.tobytes()
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "bathymetry-west.bin").write_bytes(blob)

    # Alignment against the inherited grid (assets/miami/water/bathymetry.json is read, never changed).
    east = cw.json.loads((out_dir / "bathymetry.json").read_text())
    ox, oz = cw.ORIGIN_E, cw.ORIGIN_N
    full_x0 = float(m["origin_e"]) - ox
    full_z0 = oz - float(m["origin_n"])
    x0, z0 = full_x0 + c0 * cell, full_z0 + r0 * cell
    ex0, ez0 = east["originLocal"]
    east_x1 = ex0 + east["cols"] * cell
    west_x1 = full_x0 + m["width"] * cell
    align = {
        "cellM": cell, "sameCellSize": east["cellM"] == cell,
        "sameTopZ": abs(full_z0 - ez0) < 1e-6, "sameRows": m["height"] == east["rows"],
        "xPhaseDiffM": round((full_x0 - ex0) % cell, 6), "zPhaseDiffM": round((full_z0 - ez0) % cell, 6),
        "westFullExtentLocal": {"x0": round(full_x0, 3), "x1": round(west_x1, 3), "z0": round(full_z0, 3), "z1": round(full_z0 + m["height"] * cell, 3)},
        "eastGridX0": ex0, "gapM": round(ex0 - west_x1, 6), "overlapCols": max(0, round((west_x1 - ex0) / cell)),
        "adjoins": abs(ex0 - west_x1) < 1e-6,
    }
    assert align["sameCellSize"] and align["sameTopZ"] and align["sameRows"] and align["xPhaseDiffM"] == 0 and align["adjoins"] and align["overlapCols"] == 0, align

    # Marina footprints (visual mask of water at the docks) and survey-support stats.
    cov = {r["area"]: r for r in cs.read_csv(S[COVERAGE], local)}
    gj = cs.read_json(S[AREAS], local)
    marinas = []
    cols_x = full_x0 + (np.arange(m["width"]) + 0.5) * cell
    rows_z = full_z0 + (np.arange(m["height"]) + 0.5) * cell
    for f in gj["features"]:
        pr = screen.row(AREAS, f["properties"], ["source_url", "marina_id"])
        if pr is None:
            continue
        ring = [[round(x, 2), round(z, 2)] for x, z in f["geometry"]["coordinates"][0]]
        if ring[0] == ring[-1]:
            ring = ring[:-1]
        mid = pr["marina_id"]
        inside = np.zeros((m["height"], m["width"]), bool)
        bx0, bx1 = min(p[0] for p in ring), max(p[0] for p in ring)
        bz0, bz1 = min(p[1] for p in ring), max(p[1] for p in ring)
        for ri in np.where((rows_z >= bz0) & (rows_z <= bz1))[0]:
            for ci in np.where((cols_x >= bx0) & (cols_x <= bx1))[0]:
                inside[ri, ci] = cw_pip(cols_x[ci], rows_z[ri], ring)
        cr = cov[mid]
        mine = {"reviewCells": int(inside.sum()), "surveyedCells": int((inside & surv).sum()), "modelOnlyCells": int((inside & model).sum()),
                "nodataCells": int((inside & ~any_).sum())}
        cell_stats = {"reviewCells": int(cr["review_cells"]), "surveyedCells": int(cr["surveyed_cells"]), "modelOnlyCells": int(cr["model_only_cells"]),
                      "nodataCells": int(cr["remaining_nodata_cells"])}
        sv_pts = b1[inside & surv]
        md_pts = b4[inside & model]
        marinas.append(cw.compact({
            "id": mid, "footprint": ring, "footprintAllowanceM": cw.num(pr.get("working_horizontal_allowance_m"), 1),
            "footprintBasis": "visual mask of water at the docks from the 2025-11-17 USDA NAIP orthophoto; graphic boundary only",
            "controlLocal": [cw.num(v, 2) for v in pr["control_local_xz_m"]] if pr.get("control_local_xz_m") else None,
            "cells": cell_stats,
            "cellsFromFootprint": mine,
            "survey": cw.compact({"rawCells2026": cw.intval(cr["raw_2026_cells"]), "rawCells2023": cw.intval(cr["raw_2023_cells"]),
                                   "blueTopoCells2020": cw.intval(cr["bluetopo_2020_cells"]),
                                   "minM": cw.num(cr["survey_min_m_navd88"], 3), "medianM": cw.num(cr["survey_median_m_navd88"], 3), "maxM": cw.num(cr["survey_max_m_navd88"], 3)}),
            "model": cw.compact({"medianM": cw.num(cr["model_median_m_navd88"], 3), "medianUncertaintyM": cw.num(cr["model_median_uncertainty_m"], 2)}),
            "referenceSurveyBedM": cw.num(cr["reference_survey_bed_m_navd88"], 3),
            "referenceGeneralizedBedM": cw.num(cr["reference_generalized_bed_m_navd88"], 3),
            "referenceGeneralizedUncertaintyM": cw.num(cr["reference_generalized_uncertainty_m"], 2),
            "surveySupportFraction": round(cell_stats["surveyedCells"] / cell_stats["reviewCells"], 3),
            "interiorOpen": True if mid in ("river-cove", "hurricane-cove") else None,
        }))
    marinas.sort(key=lambda d: d["id"])

    # Hurricane Cove historic contour labels (2021 permit drawing S-2, NGVD29): controls, not part of the survey bands.
    controls = []
    for row in cs.read_csv(S[CONTROLS], local):
        row = screen.row(CONTROLS, row, ["source_url"])
        if row is None:
            continue
        controls.append([cw.num(row["local_x_m"], 2), cw.num(row["local_z_m"], 2), cw.num(row["bed_contour_m_navd88"], 3), cw.num(row["bed_contour_ft_ngvd29"], 0)])
    controls.sort()

    whole = cov["west-extension"]
    sv_all, md_all = b1[surv], b4[model]
    codes = {int(k): int(v) for k, v in zip(*np.unique(b2[surv].astype(int), return_counts=True))}
    header = {
        "generated": gen,
        "format": "bathymetry-west.bin = four planes of cols x rows each, row-major north->south, west->east: [0] Int16 LE cm NAVD88 survey-supported bed, [1] Int16 LE cm NAVD88 BlueTopo model-only candidate, [2] Uint8 source code, [3] Uint16 LE working uncertainty cm",
        "file": "bathymetry-west.bin", "sha256": hashlib.sha256(blob).hexdigest(),
        "cols": int(c1 - c0), "rows": int(r1 - r0), "cellM": cell,
        "originLocal": [round(x0, 3), round(z0, 3)],
        "originNote": "outer north-west corner of cell (0,0) in packet-local metres; cell (c,r) centre = origin + ((c+0.5)*cellM, (r+0.5)*cellM). Cropped to the cells that hold data; the full west extension is westFullExtentLocal.",
        "planes": [{"name": "surveyBedCm", "type": "i2", "offsetBytes": 0}, {"name": "modelBedCm", "type": "i2", "offsetBytes": len(p0.tobytes())},
                   {"name": "sourceCode", "type": "u1", "offsetBytes": len(p0.tobytes()) * 2}, {"name": "uncertaintyCm", "type": "u2", "offsetBytes": len(p0.tobytes()) * 2 + len(p2.tobytes())}],
        "nodata": NODATA_I16, "nodataMeaning": "no value in that plane: outside the survey-supported / model-only cells (the rest of the west extension is NoData in Codex's raster, so it is not shipped)",
        "datum": "NAVD88 (GEOID18) metres x 100; same as bathymetry.bin",
        "sourceCodes": {"1": "USACE eHydro survey 26-253, 2026-09-17 (direct)", "2": "USACE eHydro survey 23-191, 2023-07-25 (direct)",
                        "3": "NOAA BlueTopo cell from the 2026 USACE survey", "4": "NOAA BlueTopo cell from the 2023 USACE survey", "5": "NOAA BlueTopo cell from the 2020-11-18 USACE survey",
                        "0": "none; model-only cells are in the model plane"},
        "alignment": align,
        "quantisation": {"stepM": 0.01, "maxErrorM": round(max(float(np.abs(p0[sv] / 100.0 - b1[sl][sv]).max()), float(np.abs(p1[md] / 100.0 - b4[sl][md]).max())), 4)},
        "stats": {"reviewCells": int(any_.sum()), "surveyCells": int(surv.sum()), "modelOnlyCells": int((model & ~surv).sum()), "bothPlanesCells": int((surv & model).sum()),
                  "surveyBySourceCode": {str(k): v for k, v in sorted(codes.items())},
                  "surveyMinM": round(float(sv_all.min()), 2), "surveyMedianM": round(float(np.median(sv_all)), 2), "surveyMaxM": round(float(sv_all.max()), 2),
                  "modelMinM": round(float(md_all.min()), 2), "modelMedianM": round(float(np.median(md_all)), 2), "modelMaxM": round(float(md_all.max()), 2),
                  "surveyUncertaintyMinM": round(float(b3[surv].min()), 2), "surveyUncertaintyMaxM": round(float(b3[surv].max()), 2),
                  "modelUncertaintyMinM": round(float(b5[model].min()), 2), "modelUncertaintyMaxM": round(float(b5[model].max()), 2),
                  "codexCoverageCsv": {"reviewCells": int(whole["review_cells"]), "surveyedCells": int(whole["surveyed_cells"]), "modelOnlyCells": int(whole["model_only_cells"])}},
        "splice": {"note": "No resampling or adjustment on the 4c grid. Six adjoining rows with values on both sides: median west-minus-east -0.220 m, range -0.433 to +0.153 m (Codex 6c method note).",
                   "medianWestMinusEastM": -0.22, "minM": -0.433, "maxM": 0.153, "adjoiningRows": 6},
        "uncertaintyNote": "Working allowance: the greater of 0.40 m and half the cell p10-p90 spread (datum, source precision, terrain); dredging and shoaling since the survey are not modelled. Model-only uncertainty is NOAA's producer figure (up to 7.9 m): placeholders for planning, including under docks.",
        "marinas": marinas,
        "hurricaneCoveHistoricControls": controls,
        "hurricaneCoveHistoricControlsFormat": "[x, z, bed contour m NAVD88, published contour ft NGVD29]",
        "hurricaneCoveHistoricControlsNote": "16 contour labels read from the 2021-09-27 permit drawing S-2 (NGVD29, offset -0.469 m to NAVD88 from NOAA VDatum). Working allowance +-5 m horizontal, +-0.40 m vertical. Dated before planned dredging, so kept out of the survey-supported plane; not a bed surface.",
        "hurricaneCoveHistoricAllowanceM": {"horizontal": 5, "vertical": 0.4},
        "gaps": ["River Cove and Hurricane Cove interior bed depths are unresolved: only 17 of 116 and 14 of 146 footprint cells are survey-supported, the rest are low-confidence BlueTopo placeholders (median uncertainty 4.04 m and 2.94 m)",
                 "River Cove developer report cites about 4-8 ft with no vertical datum or spatial distribution: a local check only, not shipped as a surface",
                 "Past or future dredging and shoaling are not modelled",
                 "Marina footprints carry about +-8 m horizontal allowance (visual mask from 2025 aerial)"],
        "sourceFamilies": ["usace-ehydro", "noaa-bluetopo", "noaa-coops", "noaa-vdatum", "usda-naip", "usace-permits"],
    }
    write_json("bathymetry-west.json", header)
    return header


def cw_pip(x, z, ring):
    return _pip(x, z, ring)
