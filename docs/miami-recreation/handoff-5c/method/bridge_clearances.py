#!/usr/bin/env python3
"""Assemble the 22-row bridge handoff and the underlying clearance observations."""
from __future__ import annotations

import argparse
import csv
import json
import math
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from pyogrio.raw import read as read_vector

FT = 0.3048
CHECKED = "2026-12-11"
FHWA = "https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson"
FDOT_VENETIAN = "https://www.fdotmiamidade.com/system/pdfgallery/b9bdec_1f2205718ecd4b80ab37c41c991296d5.pdf#page=101"
FDOT_EAST_2020 = "https://www.fdotmiamidade.com/system/pdfgallery/CRC_4_Draft_Presentation_2020-05-20.pdf#page=11"
EAST = "https://navcen.uscg.gov/sites/default/files/pdf/bridges/publicNotices/D07_PN02-26_Venetian_Biscayne_miami_FL.pdf"
WEST = "https://www.govinfo.gov/content/pkg/FR-2018-04-17/pdf/2018-08011.pdf#page=2"
CP10 = "https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp4/CPB4_C10_WEB.pdf"
CP12 = "https://www.nauticalcharts.noaa.gov/publications/coast-pilot/files/cp4/CPB4_C12_WEB.pdf"
WEST_DRAWINGS = "https://www.miamidade.gov/Apps/ISD/StratProc/ProcurementNAS/pdf_Files/20250146MCC7360/20250146__Plans_Rehab_WB_and_WP.pdf"
I395_CONTRACT = "https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2015/150223.pdf#page=104"
I395_PROPOSAL = "https://www.fdotmiamidade.com/userfiles/files/Volume%201%20Technical%20Prposal_AWdMJV.pdf#page=9"
I395_EASEMENT = "https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2014/141444.pdf#page=10"
I395_STATUS = "https://i395-miami.com/weekly-alerts/weekly-project-update-i-395-s-r-836-i-95-design-build-project-december-9-2026/"
STATION = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{}/datums.json?units=metric"

FIXED_IDS = ("874460", "874461", "874463", "874465", "874466",
             "874471", "874472", "874473", "874477", "874481")
VENETIAN_MHW_NAVD88_FT = 0.20
# Features inspected on the larger-scale harbour ENCs. Empty clearance fields are retained.
CHART_MATCHES = {
    "874459": ("US5MIACB", "02260A2E0B0C1CE4"),
    "874460": ("US5MIACC", "02262B00A53E1CE4"),
    "874461": ("US5MIACC", "02260F7248991CE4"),
    "874463": ("US5MIACC", "02262D26D8DA1CE4"),
    "874465": ("US5MIACC", "022607E872441CE4"),
    "874466": ("US5MIACC", "02262C0FDDDD1CE4"),
    "874471": ("US5MIACC", "02260EEBA5E81CE4"),
    "874472": ("US5MIACC", "0226259FE37F1CE4"),
    "874473": ("US5MIACC", "02263A48C1E91CE4"),
    "874474": ("US5MIACC", "022631985DDD1CE4"),
    "874477": ("US5MIACC", "02260F8C93481CE4"),
    "874481": ("US5MIACC", "0226269B5AAB1CE4"),
    "874541": ("US5MIACB", "02260AA7CDA21CE4"),
    "874542": ("US5MIACB", "0226061DD62D1CE4"),
    "874663": ("US5MIACB", "02260586ABF61CE4"),
    "876414": ("US5MIACB", "0226362E7AD01CE4"),
}
SOURCE_FIELDS = [
    "bridge_name", "nbi_id", "observation", "scope", "vertical_value", "vertical_unit",
    "vertical_reference", "width_value", "width_unit", "width_scope", "source_date",
    "source_identifier", "source_url", "interpretation",
]
ADDED_FIELDS = [
    "clearance_scope", "clearance_use", "screening_vertical_m", "screening_source_url",
    "chart_verccl_m", "chart_verclr_m", "chart_horclr_m", "chart_cell", "chart_lnam",
    "chart_feature_source_date", "nbi_source_url", "nbi_nav_status", "nbi_bn02_ft",
    "nbi_bn04_ft", "soffit_basis", "soffit_scope", "soffit_mhw_m_navd88",
    "soffit_datum_source_url", "soffit_uncertainty_m", "road_design_min_m",
    "road_design_scope", "road_design_source_url",
]


def quantity(value: float) -> str:
    return f"{value:.3f}"


def present(value) -> bool:
    return value is not None and not (isinstance(value, float) and math.isnan(value))


def as_chart_value(value) -> str:
    return quantity(float(value)) if present(value) else ""


def chart_observations(paths: list[Path]) -> dict:
    sources = {}
    for path in paths:
        cell = path.stem
        ds_meta, _, _, ds_columns = read_vector(path, layer="DSID", read_geometry=False)
        dataset = {key: value[0] for key, value in zip(ds_meta["fields"], ds_columns)}
        fields = ["LNAM", "VERCCL", "VERCLR", "HORCLR", "SORDAT"]
        meta, _, _, columns = read_vector(path, layer="BRIDGE", columns=fields,
                                          read_geometry=False)
        for values in zip(*columns):
            row = dict(zip(meta["fields"], values))
            row["cell"] = cell
            row["edition"] = (
                f"edition {dataset['DSID_EDTN']}, applied update {dataset['DSID_UPDN']}, "
                f"base issue {dataset['DSID_ISDT']}"
            )
            sources[cell, row["LNAM"]] = row
    return sources


def tide_offsets(paths: list[Path]) -> dict[str, float]:
    offsets = {}
    for path in paths:
        record = json.loads(path.read_text())
        assert record["epoch"] == "1983-2001", path
        station = path.stem.split("-")[-1]
        values = {d["name"]: d["value"] for d in record["datums"]}
        offsets[station] = round(values["MHW"] - values["NAVD88"], 3)
    return offsets


def crop_fraction(image, left, upper, right, lower):
    return image.crop(tuple(int(a * b) for a, b in zip(
        (left, upper, right, lower), image.size * 2,
    )))


def dark_pixels(image):
    return np.asarray(image.convert("L")) < 100


def drawing_traces(pdf: Path) -> list[tuple]:
    """Read the existing lower beam and MHW lines in the two scaled elevations."""
    plans = [(12, "874541", (69, 84), (113, 121)), (29, "874542", (59, 73), (103, 111))]
    strips = [(150, 250), (650, 735), (1165, 1235), (1435, 1505), (1925, 2000)]
    traces = []
    with tempfile.TemporaryDirectory() as temporary:
        prefix = Path(temporary) / "profile"
        for page, nbi, soffit_band, water_band in plans:
            subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-r", "300",
                            "-png", str(pdf), str(prefix)], check=True, capture_output=True)
            with Image.open(prefix.with_name(f"profile-{page}.png")) as image:
                axis = dark_pixels(crop_fraction(image, .058, .735, .082, .84))
                profile = dark_pixels(crop_fraction(image, .3, .748, .73, .85))
            axis_x = np.argmax(axis[:, :axis.shape[1] // 2].sum(axis=0))
            ticks = np.flatnonzero(axis[:, axis_x + 16:axis_x + 25].sum(axis=1) >= 6)
            assert len(ticks) >= 20 and 290 <= ticks[-1] - ticks[0] <= 310, page
            pixels_per_foot = (ticks[-1] - ticks[0]) / 60
            for index, (left, right) in enumerate(strips, 1):
                dark = profile[:, left:right].sum(axis=1)
                soffit = max(range(*soffit_band), key=dark.__getitem__)
                water = max(range(*water_band), key=dark.__getitem__)
                assert min(dark[soffit], dark[water]) >= .45 * (right - left), (page, index)
                height = (water - soffit) / pixels_per_foot
                traces.append((nbi, page, index, height))
    return traces


def water_inventory(inventory: dict, nbi_id: str) -> dict:
    return next(f for f in inventory[nbi_id]["Features"] if f["FeatureType_BF01"] == "W01")


def add_inventory(row: dict, inventory: dict) -> None:
    ids = row["nbi_id"].split("|") if row["nbi_id"] else []
    if not ids:
        return
    water = [water_inventory(inventory, nbi_id) for nbi_id in ids]
    row.update(nbi_source_url=FHWA, nbi_nav_status="|".join(f["NavWaterway_BN01"] for f in water),
               nbi_bn02_ft="|".join(str(f["NavMinVertClearance_BN02"] or "") for f in water).strip("|"),
               nbi_bn04_ft="|".join(str(f["NavChannelWidth_BN04"] or "") for f in water).strip("|"))


def datum_for(row: dict, tides: dict) -> tuple[float, str]:
    name = row["bridge_name"]
    if name.startswith("Venetian"):
        return VENETIAN_MHW_NAVD88_FT * FT, EAST + "#page=7"
    if name.startswith("MacArthur Causeway east"):
        station = "8723170"
    elif any(name.startswith(x) for x in ("Rickenbacker", "William Powell", "Bear Cut")):
        station = "8723214"
    else:
        station = "8723165"
    return tides[station], STATION.format(station)


def add_soffit(row: dict, tides: dict) -> None:
    if not row["vertical_clearance_closed_m"]:
        return
    offset, source = datum_for(row, tides)
    clearance = float(row["vertical_clearance_closed_m"])
    row.update(soffit_m_navd88=quantity(clearance + offset),
               soffit_basis="drawing trace plus nearby MHW transfer"
               if row["basis"] == "estimated" else "published MHW clearance plus local datum transfer",
               soffit_scope=row["clearance_scope"],
               soffit_mhw_m_navd88=quantity(offset), soffit_datum_source_url=source)


def revise(row: dict, charts: dict, traces: list[tuple]) -> None:
    name = row["bridge_name"]
    if name.startswith("Brickell Key Drive"):
        row.update(nbi_id="876414", clearance_scope="charted 49 ft fixed opening",
                   notes="Coast Pilot 8 ft MHW and 49 ft fixed span. NOAA ENC gives 2.4 m and 14.9 m. "
                         "FHWA 876414 confirms 8 ft and lists a 56 ft inventory channel width. "
                         "Keep the 49 ft documented opening as the conservative geometry.")
    nbi = row["nbi_id"].split("|")[0]
    chart_key = CHART_MATCHES.get(nbi)
    if chart_key:
        chart = charts[chart_key]
        row.update(chart_verccl_m=as_chart_value(chart["VERCCL"]),
                   chart_verclr_m=as_chart_value(chart["VERCLR"]),
                   chart_horclr_m=as_chart_value(chart["HORCLR"]),
                   chart_feature_source_date=chart["SORDAT"] or "",
                   chart_cell=chart["cell"], chart_lnam=chart["LNAM"])
    if nbi in FIXED_IDS:
        row.update(passage="center of middle span", clearance_scope="maximum at arch center above MHW",
                   clearance_use="geometry only", vertical_clearance_closed_m=quantity((4 + 5/12) * FT),
                   clearance_datum="MHW", source_url=FDOT_VENETIAN, basis="published", confidence="med",
                   notes="FDOT gives 4 ft 5 in maximum MHW headroom at center of middle span. "
                         "FHWA BN01=N. Pier-side, utility and full-width minimum remain open.")
        if row["chart_verclr_m"]:
            row.update(alternate_vertical_clearance_m=row["chart_verclr_m"],
                       alternate_vertical_source_url=f"https://charts.noaa.gov/ENCs/{row['chart_cell']}.zip",
                       notes=row["notes"] + " Older underlying ENC feature gives 1.8 m with unspecified cross-span location. Use the lower FDOT center control for recreation.")
        if row["chart_horclr_m"]:
            row.update(horizontal_clearance_m=row["chart_horclr_m"],
                       horizontal_basis="NOAA charted opening width with varying arch height",
                       horizontal_source_url=f"https://charts.noaa.gov/ENCs/{row['chart_cell']}.zip")
    elif nbi == "874459":
        row.update(clearance_scope="closed at fender faces", screening_vertical_m=quantity(12 * FT),
                   screening_source_url=WEST, alternate_vertical_clearance_m=quantity(16 * FT),
                   alternate_vertical_source_url=FDOT_VENETIAN,
                   notes="USCG 12 ft MHW and 90 ft between fenders. FDOT confirms 12 ft at fenders "
                         "and 16 ft MHW at channel center, matching the separate FHWA 16 ft value.")
    elif nbi == "874474":
        row.update(clearance_scope="existing closed low member per USCG notice 2-26",
                   screening_vertical_m=quantity(6.08 * FT), screening_source_url=EAST + "#page=1",
                   notes="February 2026 USCG existing cover-table values are 6.08 ft MHW and 72 ft. "
                         "Old Coast Pilot and NOAA ENC use about 5 ft. Use the 2026 existing values. "
                         "Proposed width 81.67 ft, p2 and sheet 5 proposed vertical callouts are separately tabulated.")
    elif nbi == "874663":
        row.update(clearance_scope="charted closed opening at Miami River mile 0.3",
                   clearance_use="charted geometry; use separate 19 ft minimum for conservative screening",
                   horizontal_clearance_m=row["chart_horclr_m"],
                   horizontal_source_url="https://charts.noaa.gov/ENCs/US5MIACB.zip",
                   horizontal_basis="charted HORCLR", source_url=CP10 + "#page=31",
                   screening_vertical_m=quantity(19 * FT), screening_source_url=FHWA,
                   notes="Use 21 ft MHW for charted geometry and the derived charted soffit. "
                         "Use 19 ft separately as the conservative screening minimum for both leaf structures. "
                         "The FL26 feature does not encode the approved-plan datum. Differences in reference "
                         "plane or low point remain possible. Chart HORCLR is 27.4 m. The 118 ft inventory width is separate.")
    elif nbi == "874541":
        lowest = min(trace[3] for trace in traces)
        row.update(passage="representative wetted bays of both West bridges",
                   vertical_clearance_closed_m=quantity(round(lowest, 1) * FT), clearance_datum="MHW",
                   clearance_scope="lowest of ten plotted mid-bay beam profiles above drawn MHW",
                   clearance_use="geometry only", basis="estimated", confidence="low",
                   uncertainty_m="0.400", soffit_uncertainty_m="0.400",
                   source_url=WEST_DRAWINGS + "#page=12",
                   notes="S-12 (eastbound 874541) and S-29 (westbound 874542) graphical traces. "
                         "Both BN01=N. No charted or field-verified opening. Clear width, full-span minimum "
                         "and beam appurtenances remain open. Separate from William Powell 874545.")
    elif nbi == "874545":
        row.update(clearance_scope="charted main ICW opening",
                   screening_vertical_m=quantity(75 * FT),
                   screening_source_url=WEST_DRAWINGS + "#page=47",
                   notes="Coast Pilot and FL26 give 76 ft MHW. Rehab sheet S-47 gives 76 ft 10 in "
                         "within the fender bay and 78 ft 4 in / 75 ft at separate lateral points. "
                         "Use 75 ft for conservative whole-bay screening if the lateral position is unspecified.")
    elif name == "I-395 Signature Bridge":
        row.update(passage="road: NE 2 Avenue and Biscayne Boulevard", clearance_use="design requirement only",
                   clearance_scope="marine clearance inapplicable",
                   road_design_min_m=quantity(25 * FT), road_design_scope="roadway east of FEC per RFP",
                   road_design_source_url=I395_CONTRACT, source_url=I395_STATUS,
                   notes="RFP 25 ft east of FEC, 19 ft to west. Use 7.620 m as the documented east-side road "
                         "design minimum in place of the MI4 7.5 m estimate. Current replacement observations "
                         "remain construction status. Current field-verified minimum, new structure IDs "
                         "and as-built NAVD88 soffit are open. Separate from the MacArthur navigable spans.")
    if row["vertical_clearance_closed_m"] and not row.get("clearance_scope"):
        row["clearance_scope"] = f"published {row['passage']} clearance above MHW"
    if row["vertical_clearance_closed_m"] and not row.get("clearance_use"):
        row["clearance_use"] = "published clearance within stated passage scope"
    row["checked_date"] = CHECKED


def observations(rows: list[dict], inventory: dict, charts: dict, traces: list[tuple]) -> list[dict]:
    output = []

    def add(row, kind, source, scope, identifier="", vertical="", unit="", reference="",
            width="", width_unit="", width_scope="", date="", note="", structure=None):
        output.append(dict(bridge_name=row["bridge_name"], nbi_id=structure or row["nbi_id"],
                           observation=kind, scope=scope, vertical_value=vertical,
                           vertical_unit=unit, vertical_reference=reference, width_value=width,
                           width_unit=width_unit, width_scope=width_scope, source_date=date,
                           source_identifier=identifier, source_url=source, interpretation=note))

    for row in rows:
        for structure in filter(None, row["nbi_id"].split("|")):
            water = water_inventory(inventory, structure)
            add(row, "FHWA inventory", FHWA, water["FeatureName_BF03"], "BN01=" + water["NavWaterway_BN01"],
                water["NavMinVertClearance_BN02"], "ft", "permit reference not stated in feature",
                water["NavChannelWidth_BN04"], "ft", "BN04 navigation channel width", "2026",
                "No BN02/BN04 values for a waterway coded N.", structure=structure)
            if structure not in CHART_MATCHES:
                continue
            chart = charts[CHART_MATCHES[structure]]
            closed = as_chart_value(chart["VERCCL"])
            fixed = as_chart_value(chart["VERCLR"])
            add(row, "NOAA ENC BRIDGE", f"https://charts.noaa.gov/ENCs/{chart['cell']}.zip",
                "VERCCL closed" if closed else "VERCLR fixed" if fixed else "no clearance on matched feature",
                f"{chart['cell']} {chart['LNAM']}", closed or fixed, "m", "charted high-water reference",
                as_chart_value(chart["HORCLR"]), "m", "charted HORCLR",
                chart["SORDAT"], chart["edition"], structure)
        if row["nbi_id"] in FIXED_IDS:
            add(row, "FDOT existing bridge study", FDOT_VENETIAN, "maximum at center of middle span",
                "Draft EA p94 / PDF p101", round(4 + 5/12, 6), "ft", "MHW", date="2021-03",
                note="4 ft 5 in. One published geometry control applies to Bridges 2–9, 11 and 12.")
        elif row["nbi_id"] == "874459":
            for v, scope in [(12, "closed at fenders"), (16, "closed at channel center")]:
                add(row, "FDOT existing bridge study", FDOT_VENETIAN, scope, "Draft EA p94 / PDF p101",
                    v, "ft", "MHW", date="2021-03")
        elif row["nbi_id"] == "874474":
            add(row, "USCG current existing cover table", EAST + "#page=1", "minimum closed low member",
                "Public Notice 2-26", 6.08, "ft", "MHW", 72, "ft", "existing horizontal",
                "2026-02-06")
            add(row, "USCG proposed cover table", EAST + "#page=1", "minimum closed low member",
                "Public Notice 2-26", 6.08, "ft", "MHW", 81.67, "ft", "proposed horizontal",
                "2026-02-06", "Proposed height pending reconciliation with page 2 and sheet 5.")
            add(row, "USCG proposed floodplain text", EAST + "#page=2", "navigation span low member",
                "Public Notice 2-26", 10.5, "ft", "NAVD88", date="2026-02-06",
                note="Proposed low member elevation. Keep separate from existing closed height.")
            for v, scope in [(8.09, "MVC arrow near side"), (10.91, "VC arrow at center")]:
                add(row, "USCG proposed permit drawing", EAST + "#page=7", scope, "sheet 5 of 8",
                    v, "ft", "drawing clearance arrows", date="2025-12-23",
                    note="Conceptual drawing value. Differences in scope and reference point remain open.")
            for v, scope in [(6, "closed at fender"), (10, "closed at center")]:
                add(row, "FDOT older existing drawing", FDOT_EAST_2020, scope, "PDF p11",
                    v, "ft", "MHW", date="2020-05")
        elif row["nbi_id"] == "874541|874542":
            for nbi, page, index, height in traces:
                add(row, "rehab drawing graphical estimate", WEST_DRAWINGS + f"#page={page}",
                    f"selected mid-bay graphical strip {index}", f"S-{page}",
                    round(height, 2), "ft", "drawn MHW", note="Representative profile, geometry only.",
                    structure=nbi)
        elif row["nbi_id"] == "874545":
            for v, scope in [(78 + 4/12, "fender bay west labeled lateral point"),
                             (76 + 10/12, "fender bay labeled interior control"),
                             (75, "fender bay east labeled lateral point")]:
                add(row, "rehab drawing dimension", WEST_DRAWINGS + "#page=47", scope,
                    "S-47", round(v, 6), "ft", "MHW", note="Separate from the 76 ft Coast Pilot value.")
        elif row["bridge_name"] == "I-395 Signature Bridge":
            for value, scope, source, label in [
                (25, "RFP roadway east of FEC", I395_CONTRACT, "I-395 RFP PDF p104"),
                (19, "RFP roadway west of FEC", I395_CONTRACT, "I-395 RFP PDF p104"),
                (63, "design proposal at NW 3rd Avenue", I395_PROPOSAL, "Technical Proposal p5 / PDF p9"),
                (16.5, "reconstruction minimum over NE 2 Avenue road crown", I395_EASEMENT, "2014 easement"),
            ]:
                add(row, "I-395 road clearance", source, scope, label, value, "ft", "road crown or roadway",
                    note="Contract or legal/design control. Separate from the field-verified as-built minimum.")
            add(row, "I-395 legal floor", I395_EASEMENT, "post-reconstruction NE 2 Avenue easement",
                "2014 easement Exhibit A", 23.58, "ft", "NAVD88", date="2014",
                note="Legal easement boundary. Separate from the constructed low member.")
            for structure in ("870373", "870575"):
                for feature in inventory[structure]["Features"]:
                    if feature["FeatureLocation_BF02"] != "B":
                        continue
                    road = feature["FeatureName_BF03"]
                    if road not in ("NE 2ND AVE", "BISCAYNE BLVD (US-1)"):
                        continue
                    add(row, "legacy I-395 roadway minimum", FHWA, road, "BH13",
                        feature["HwyMinVertClearance_BH13"], "ft", "roadway", date="2026",
                        note="1970 structure record. Separate from the Signature replacement.", structure=structure)
    return output


def write_rows(path: Path, fields: list[str], rows: list[dict]) -> None:
    with path.open("x", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--fhwa", type=Path, required=True)
    parser.add_argument("--enc", type=Path, nargs=2, required=True)
    parser.add_argument("--tides", type=Path, nargs=3, required=True)
    parser.add_argument("--rickenbacker-plans", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--observations-output", type=Path, required=True)
    args = parser.parse_args()
    with args.baseline.open(encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        rows = list(reader)
        fields = reader.fieldnames + ADDED_FIELDS
    assert len(rows) == 22 and len({row["bridge_name"] for row in rows}) == 22
    data = json.loads(args.fhwa.read_text())
    inventory = {f["properties"]["BridgeNo_BID01"]: f["properties"] for f in data["features"]}
    charts = chart_observations(args.enc)
    tides = tide_offsets(args.tides)
    traces = drawing_traces(args.rickenbacker_plans)
    for row in rows:
        row.update(dict.fromkeys(ADDED_FIELDS, ""))
        revise(row, charts, traces)
        add_inventory(row, inventory)
        add_soffit(row, tides)
    assert sum(bool(row["soffit_m_navd88"]) for row in rows) == 21
    write_rows(args.output, fields, rows)
    write_rows(args.observations_output, SOURCE_FIELDS, observations(rows, inventory, charts, traces))


if __name__ == "__main__":
    main()
