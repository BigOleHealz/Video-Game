#!/usr/bin/env python3
"""Replay the FHWA, plan and pier-deck table extraction with staged source files."""
from __future__ import annotations

import argparse
import csv
import json
from math import atan2, degrees, hypot
from pathlib import Path
import sys

DATE = "2026-12-11"
FT_TO_M = 0.3048
FHWA = "https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson"
FHWA_2025 = "https://www.fhwa.dot.gov/bridge/nbi/2025/FL25.txt"
LIDAR = "https://www.fisheries.noaa.gov/inport/item/76028"
TILE_ROOT = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/"
PIER_OWNER = "https://www.miamidade.gov/govaction/legistarfiles/MinMatters/Y2023/231828min.pdf#page=10"
PLANS = "https://www.miamidade.gov/Apps/ISD/StratProc/ProcurementNAS/pdf_Files/20230004MCC7360/20230004__Structural_Plans.pdf"
USCG_EAST = "https://navcen.uscg.gov/sites/default/files/pdf/bridges/publicNotices/D07_PN02-26_Venetian_Biscayne_miami_FL.pdf"
USCG_WEST = "https://www.govinfo.gov/content/pkg/FR-2018-04-17/pdf/FR-2018-04-17.pdf"
FEDERAL_LICENSE = "U.S. federal public-domain data"
PLAN_LICENSE = "County public procurement drawing; license not stated; measured facts only"
OSM_LICENSE = "ODbL 1.0; © OpenStreetMap contributors"
OSM_BOXES = {
    "west": "https://api.openstreetmap.org/api/0.6/map.json?bbox=-80.183,25.789,-80.179,25.791",
    "east": "https://api.openstreetmap.org/api/0.6/map.json?bbox=-80.154,25.790,-80.151,25.793",
}
STRUCTURES = {
    "874541": "Rickenbacker West eastbound (operator inventory)",
    "874542": "Rickenbacker West westbound",
    "874543": "Rickenbacker East Fishing Pier",
    "876414": "Brickell Key Drive",
    "876731": "Star Island Bridge Road",
}
METRICS = {
    "total_length": "TotalBridgeLength_BG02",
    "maximum_span": "MaxSpanLength_BG03",
    "width_out_to_out": "BridgeWidthOut_BG05",
    "width_curb_to_curb": "BridgeWidthCurb_BG06",
}
NAV_FIELDS = {
    "BN01": "NavWaterway_BN01",
    "BN02": "NavMinVertClearance_BN02",
    "BN03": "MovableMaxNavVertClearance_BN03",
    "BN04": "NavChannelWidth_BN04",
    "BN05": "NavChannelMinHorizClearance_BN05",
    "BN06": "SubstructNavProtection_BN06",
}


def pipe(values):
    return "|".join(str(value) for value in values)


def write_table(target, rows):
    with target.open("x", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def clean_number(number, digits=3):
    if number is None:
        return ""
    return f"{number:.{digits}f}"


def inventory(cache, project_frame):
    collection = json.loads((cache / "fhwa-fl26.raw").read_text(encoding="utf-8"))
    features = {
        feature["properties"]["BridgeNo_BID01"]: feature
        for feature in collection["features"]
        if feature["properties"]["BridgeNo_BID01"] in STRUCTURES
    }
    fl25 = (cache / "fhwa-fl25.raw").read_text(encoding="ascii").splitlines()
    ids_2025 = {line[3:18].strip() for line in fl25}

    for bridge_id, name in STRUCTURES.items():
        feature = features.get(bridge_id)
        props = feature["properties"] if feature else {}
        dimensions = {}
        for metric_name, key in METRICS.items():
            measured_feet = props.get(key)
            dimensions[f"{metric_name}_ft"] = measured_feet
            dimensions[f"{metric_name}_m"] = clean_number(
                measured_feet * FT_TO_M if measured_feet is not None else None
            )
        water = next(
            (item for item in props.get("Features", [])
             if item["FeatureLocation_BF02"] == "B" and item["FeatureType_BF01"].startswith("W")),
            {},
        )
        under = [item for item in props.get("Features", []) if item["FeatureLocation_BF02"] == "B"]
        carried = next(
            (item for item in props.get("Features", [])
             if item["FeatureLocation_BF02"] == "C" and item["FeatureType_BF01"] == "H01"),
            {},
        )
        x, z = project_frame.lonlat_to_local(*feature["geometry"]["coordinates"]) if feature else (None, None)
        if not feature:
            status = "not published in FL26"
        elif water.get("NavWaterway_BN01") == "N":
            status = "BN01=N; no numeric under-clearance reported"
        else:
            status = "published dimensions"
        yield {
            "mode": "delta",
            "structure_id": bridge_id,
            "name": name,
            "status": status,
            "fl25_record": "present" if bridge_id in ids_2025 else "absent",
            "fl26_carried_road_label": carried.get("FeatureName_BF03", ""),
            "fl26_crossing_label": water.get("FeatureName_BF03", ""),
            "x_m": clean_number(x),
            "z_m": clean_number(z),
            **dimensions,
            **{key: water.get(field, "") for key, field in NAV_FIELDS.items()},
            "BH12_B_on_feature_below_ft": pipe(
                item["HwyMaxVertClearance_BH12"] for item in under
                if item.get("HwyMaxVertClearance_BH12") is not None
            ),
            "BH13_B_on_feature_below_ft": pipe(
                item["HwyMinVertClearance_BH13"] for item in under
                if item.get("HwyMinVertClearance_BH13") is not None
            ),
            "BH14_B_on_feature_below_ft": pipe(
                item["HwyMinHorizClearanceLeft_BH14"] for item in under
                if item.get("HwyMinHorizClearanceLeft_BH14") is not None
            ),
            "BH15_B_on_feature_below_ft": pipe(
                item["HwyMinHorizClearanceRight_BH15"] for item in under
                if item.get("HwyMinHorizClearanceRight_BH15") is not None
            ),
            "BRR02_B_on_feature_below_ft": pipe(
                item["RailroadMinVertClearance_BRR02"] for item in under
                if item.get("RailroadMinVertClearance_BRR02") is not None
            ),
            "carried_BH13_raw_ft": carried.get("HwyMinVertClearance_BH13", ""),
            "datum": "relative navigation or road reference plane; no NAVD88 tie",
            "uncertainty": "inventory accuracy unspecified; 0.1 ft dimensional encoding" if feature else "unknown",
            "method": "FL26 SNBI code selection; dimensional feet × 0.3048; FL25 checked by item 008",
            "source_url": FHWA,
            "secondary_source_url": FHWA_2025 if feature else PIER_OWNER,
            "retrieval_date": DATE,
            "licence": FEDERAL_LICENSE,
        }


def pier_samples(repo):
    source = repo / "docs/miami-recreation/data/islands/island-bridge-decks.csv"
    with source.open(newline="", encoding="utf-8") as stream:
        for row in csv.DictReader(stream):
            if row["bridge_id"] != "874543":
                continue
            yield {
                "mode": "complete_extract",
                "structure_id": row["bridge_id"],
                "axis_station_m": row["axis_distance_m"],
                "direction": row["direction"],
                "x_m": row["x_m"],
                "z_m": row["z_m"],
                "value": row["deck_top_m_navd88"],
                "unit": "m",
                "datum": "NAVD88/GEOID18",
                "q25_m_navd88": row["q25_m_navd88"],
                "q75_m_navd88": row["q75_m_navd88"],
                "returns": row["points"],
                "uncertainty": "Q25–Q75 in adjacent columns is return spread; survey uncertainty not established here",
                "method": f'Lidar class {row["class_code"]} median in {row["window_along_m"]} × {row["window_cross_m"]} m window; packet row transcribed',
                "survey_year": row["survey_year"],
                "source_url": LIDAR,
                "tile_urls": pipe(TILE_ROOT + item for item in row["copc_tiles"].split("|")),
                "retrieval_date": DATE,
                "licence": FEDERAL_LICENSE,
            }


def plan_controls(cache, project_frame):
    # Coordinates are pixels in the named drawing windows at 3 px per PDF point.
    # The western horizontal scale is checked separately with the 90 ft between fenders.
    traces = (
        ("874459", "west", 403303028, 6, 5.4, 984.0, 451.9, (622.3, 1345.4), (364.3, 364.3)),
        ("874474", "east", 993099871, 8, 5.4, 1161.3, 317.2, (945.3, 1376.3), (256.7, 256.0)),
    )
    for bridge, side, way_id, page, pixels_per_foot, join, zero, pivots, ys in traces:
        data = json.loads((cache / f"osm-{side}.raw").read_text(encoding="utf-8"))
        way = next(item for item in data["elements"] if item["type"] == "way" and item["id"] == way_id)
        nodes = {item["id"]: item for item in data["elements"] if item["type"] == "node"}
        endpoints = sorted(
            project_frame.lonlat_to_local(nodes[node]["lon"], nodes[node]["lat"])
            for node in (way["nodes"][0], way["nodes"][-1])
        )
        west, east = endpoints
        distance = hypot(east[0] - west[0], east[1] - west[1])
        midpoint = ((west[0] + east[0]) / 2, (west[1] + east[1]) / 2)
        heading = ((east[0] - west[0]) / distance, (east[1] - west[1]) / distance)
        permission = f"{PLAN_LICENSE}; {OSM_LICENSE}"

        def row(metric, leaf, value, unit, datum, allowance, method, x="", z="", src=None, licence=None):
            return {
                "mode": "delta",
                "structure_id": bridge,
                "leaf": leaf,
                "metric": metric,
                "value": value,
                "unit": unit,
                "datum": datum,
                "x_m": x,
                "z_m": z,
                "uncertainty": allowance,
                "method": method,
                "source_url": src or f"{PLANS}#page={page}",
                "position_source_url": OSM_BOXES[side] if x != "" else "",
                "retrieval_date": DATE,
                "licence": licence or PLAN_LICENSE,
            }

        for label, px, py in zip(("west", "east"), pivots, ys):
            offset = (px - join) / pixels_per_foot * FT_TO_M
            allowance = "±1.5 m mapping allowance" if side == "west" else "±0.8 m mapping allowance"
            yield row("leaf_working_length_trunnion_to_closed_meeting_station", label,
                      clean_number(abs(offset), 1), "m", "drawing horizontal distance", allowance,
                      "Scaled horizontal working length from trunnion to centre join; heel excluded")
            x = midpoint[0] + heading[0] * offset
            z = midpoint[1] + heading[1] * offset
            yield row("hinge_centre_along_road_axis", label, clean_number(offset, 1), "m",
                      "signed station relative to centre join (+ east); horizontal packet-local",
                      "±6 m provisional allowance for centre registration and plan scaling",
                      f"Signed drawing offset anchored at the midpoint and bearing of OSM way {way_id}; model placement",
                      clean_number(x, 1), clean_number(z, 1), licence=permission)
            yield row("hinge_elevation_drawing_only", label, clean_number((zero - py) / pixels_per_foot * FT_TO_M, 1),
                      "m", "unidentified B-05/B-07 section datum; NAVD88 unmeasured",
                      "±0.2 m reading allowance; datum offset unknown",
                      "Scaled trunnion ordinate on 5 ft vertical graduation")

        if side == "west":
            yield row("opening_angle", "both", 74, "degree", "from closed horizontal reference",
                      "typical as drawn; installed limit switch and current travel unverified",
                      "B-05 explicitly dimensions the open position 74° typical")
            yield row("open_vertical_clearance", "both", "not published", "m", "regulated navigation reference",
                      "unknown", "Checked B-05, federal rule, Coast Pilot and SNBI BN03; B-05 shows the open leaves but gives no regulated open clearance",
                      src=f"{USCG_WEST}#page=18", licence=FEDERAL_LICENSE)
            yield row("horizontal_clearance_between_fenders", "both", "27.432", "m", "horizontal between fenders",
                      "published whole-foot value; survey error unstated", "USCG 90 ft × 0.3048",
                      src=f"{USCG_WEST}#page=18", licence=FEDERAL_LICENSE)
        else:
            vectors = ((976 - 940, 214 - 95), (1378 - 1343, 214 - 97))
            east_angle = sum(degrees(atan2(dy, dx)) for dx, dy in vectors) / len(vectors)
            yield row("opening_angle_drawing_only", "both", round(east_angle), "degree", "from drawn horizontal",
                      "±4° line-reading allowance; schematic pose and exact stop unverified",
                      "Straight dashed leading-edge segments of both leaves in B-07 elevation; no angle dimension on sheet")
            yield row("open_vertical_clearance", "both", "unlimited", "categorical", "USCG existing navigation span",
                      "USCG published category; clearance outside the navigation span unspecified",
                      "USCG Notice 2-26 existing bridge table",
                      src=f"{USCG_EAST}#page=1", licence=FEDERAL_LICENSE)
            yield row("open_horizontal_clearance", "both", "21.9456", "m", "USCG existing navigation span",
                      "published whole-foot value; survey error unstated", "USCG existing open/closed 72 ft × 0.3048",
                      src=f"{USCG_EAST}#page=1", licence=FEDERAL_LICENSE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    sys.path.insert(0, str(args.repo / "tools/miami/py"))
    import frame

    args.output_dir.mkdir(parents=True, exist_ok=True)
    write_table(args.output_dir / "bridge-inventory-delta.csv", list(inventory(args.source_dir, frame)))
    write_table(args.output_dir / "east-fishing-pier-deck-874543.csv", list(pier_samples(args.repo)))
    write_table(args.output_dir / "venetian-drawbridges-delta.csv", list(plan_controls(args.source_dir, frame)))


if __name__ == "__main__":
    main()
