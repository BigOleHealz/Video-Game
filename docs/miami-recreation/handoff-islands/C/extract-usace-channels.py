#!/usr/bin/env python3
"""Extract the Miami Harbor NCF reach geometry and September 2026 eHydro minima."""

import argparse
import csv
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

DATE = "2026-12-11"
PROJECT = "CESAJ_MH_01_MIH"
LICENSE = "US federal government work (public domain)"
SERVICE_ROOT = "https://services7.arcgis.com/n1YM8pTrFmm7L4hs/arcgis/rest/services/"
NCF_URL = SERVICE_ROOT + "National_Channel_Framework/FeatureServer/2/query?" + urlencode({
    "where": f"channelareaidfk='{PROJECT}'",
    "outFields": "*",
    "returnGeometry": "true",
    "outSR": 4326,
    "f": "geojson",
})
ARCHIVE_ROOT = "https://ehydroprod.blob.core.usgovcloudapi.net/ehydro-surveys/CESAJ/"
SURVEY_DATES = tuple(f"2026-09-{day}" for day in range(13, 17))
CCR_ROW = re.compile(
    r"^(?P<name>.+?)\s+(?P<date>\d{2}-\d{2}-\d{4})\s+"
    r"(?P<width>\d+)\s+(?P<length>\d+\.\d+)\s+(?P<authorized>\d+\.\d+)\s+"
    r"(?P<quarters>(?:(?:\d+\.\d+/\d+|no data)\s*){4})\s*\n"
    r"Reach ID\s+(?P<reach>\S+)", re.MULTILINE,
)


def download(url):
    with urlopen(url, timeout=60) as response:
        content = response.read()
        print(f"{response.status}\t{url}", file=sys.stderr)
        return content


def footprints(cache, to_local, origin):
    source = (cache / "ncf-2.geojson").read_bytes() if cache else download(NCF_URL)
    features = []
    selected = [feature for feature in json.loads(source)["features"]
                if feature["properties"]["channelareaidfk"] == PROJECT]
    for feature in sorted(selected, key=lambda feature: feature["properties"]["OBJECTID"]):
        props = feature["properties"]
        source_geometry = feature["geometry"]
        if source_geometry["type"] not in {"Polygon", "MultiPolygon"}:
            raise ValueError(f"Unexpected geometry {source_geometry['type']}")
        polygons = source_geometry["coordinates"]
        if source_geometry["type"] == "Polygon":
            polygons = [polygons]
        local_polygons = [
            [[[round(value, 3) for value in to_local(*xy)] for xy in ring]
             for ring in polygon]
            for polygon in polygons
        ]
        reach_id = props["channelreachidpk"].removeprefix("CESAJ_")
        features.append({
            "type": "Feature",
            "id": reach_id,
            "geometry": {
                "type": source_geometry["type"],
                "coordinates": local_polygons[0] if source_geometry["type"] == "Polygon" else local_polygons,
            },
            "properties": {
                "row_mode": "delta",
                "name": props["sdsfeaturedescription"],
                "ncf_objectid": props["OBJECTID"],
                "ncf_channel_reach_id": props["channelreachidpk"],
                "status": "published NCF authorized footprint",
                "value": props["depthauthorized"],
                "unit": "ft (as published in NCF)",
                "maintained_depth_ft": props["depthmaintained"],
                "datum": "horizontal NAD83 UTM 17N packet-local; vertical datum unspecified in NCF attributes",
                "depth_m_navd88": None,
                "uncertainty": "NCF horizontal accuracy and depth field uncertainty not published",
                "method": "USACE NCF ChannelReach polygon transformed by tools/miami/py/frame.py",
                "source_url": NCF_URL,
                "retrieval_date": DATE,
                "license": LICENSE,
            },
        })
    if len(features) != 11 or len({feature["id"] for feature in features}) != 11:
        raise ValueError("Expected 11 distinct Miami Harbor reaches")
    return {
        "type": "FeatureCollection",
        "metadata": {
            "row_mode": "delta",
            "coordinate_frame": {
                "crs": "EPSG:26917",
                "utm_origin_easting_m": origin[0],
                "utm_origin_northing_m": origin[1],
                "axes": "x east, z south, metres",
            },
        },
        "features": features,
    }


def channel_conditions(cache):
    rows = []
    for date in SURVEY_DATES:
        job = f"MH_01_MIH_{date.replace('-', '')}_CS_2026_230_HF"
        url = f"{ARCHIVE_ROOT}CESAJ_DIS_{job}.ZIP"
        if cache:
            report = (cache / f"{job}-{job}_SCCR.txt").read_text()
            metadata = (cache / f"{job}-{job}.XML").read_text(encoding="cp1252")
        else:
            archive = zipfile.ZipFile(io.BytesIO(download(url)))
            names = archive.namelist()
            report = archive.read(next(n for n in names if n.endswith(f"{job}_SCCR.txt"))).decode()
            metadata = archive.read(next(n for n in names if n.endswith(f"{job}.XML"))).decode("cp1252")
        if "<altdatum>MLLW</altdatum>" not in metadata or "Implied_Vertical_Accuracy: +/- 0.5 Feet" not in metadata:
            raise ValueError(f"Unexpected depth metadata in {job}")
        for match in CCR_ROW.finditer(report.replace("\r\n", "\n")):
            quarters = re.findall(r"\d+\.\d+/\d+|no data", match["quarters"])
            depths = [float(quarter.split("/")[0]) if quarter != "no data" else None
                      for quarter in quarters]
            coverage = [int(quarter.split("/")[1]) if quarter != "no data" else None
                        for quarter in quarters]
            us_survey_foot = 1200 / 3937
            row = {
                "row_mode": "delta",
                "reach_id": match["reach"],
                "reach": match["name"].strip(),
                "survey_date": date,
                "report_date": "2026-09-24",
                "status": "published surveyed-quarter minima",
                "authorized_depth_ft": match["authorized"],
                "value": round(min(depth for depth in depths if depth is not None) * us_survey_foot, 3),
                "unit": "m depth below MLLW",
                "datum": "MLLW, NOAA tidal epoch 1983–2001; NAVD88 not converted",
                "depth_m_navd88": "",
                "uncertainty": "±0.1524 m implied by survey metadata, plus unsurveyed area where coverage <100%",
                "method": "USACE eHydro SCCR minimum of the reported quarter depths; US survey ft × 1200/3937",
                "source_url": url,
                "source_member": f"{job}_SCCR.txt",
                "retrieval_date": DATE,
                "license": LICENSE,
            }
            for index, label in enumerate(("left_outside", "left_inside", "right_inside", "right_outside")):
                row[f"{label}_min_ft"] = depths[index]
                row[f"{label}_coverage_pct"] = coverage[index]
            rows.append(row)
    if len(rows) != 17:
        raise ValueError(f"Expected 17 survey/reach rows; got {len(rows)}")
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True, help="Checkout with tools/miami/py/frame.py")
    parser.add_argument("--output", type=Path, required=True, help="Existing empty destination")
    parser.add_argument("--cache", type=Path, help="Directory with original API response and survey ZIP members")
    args = parser.parse_args()
    sys.path.insert(0, str(args.repo / "tools/miami/py"))
    from frame import ORIGIN_E, ORIGIN_N, lonlat_to_local

    features = footprints(args.cache, lonlat_to_local, (ORIGIN_E, ORIGIN_N))
    rows = channel_conditions(args.cache)
    if set(row["reach_id"] for row in rows) != set(feature["id"] for feature in features["features"]):
        raise ValueError("NCF reach IDs and eHydro report IDs differ")
    with (args.output / "usace-channel-footprints-delta.geojson").open("x") as handle:
        json.dump(features, handle, separators=(",", ":"))
        handle.write("\n")
    with (args.output / "usace-channel-depths-delta.csv").open("x", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
