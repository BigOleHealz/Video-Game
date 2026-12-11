"""Sample public 2021 NOAA LiDAR for exterior headwalls and north quay aprons.

pip install 'laspy[lazrs]' numpy pyproj pyshp shapely
See port-waterfront.md for invocation, survey limitations and interpretation.
"""
import argparse
import json
from pathlib import Path

import laspy
import numpy as np
import shapefile
from pyproj import Transformer
from shapely.geometry import LineString, box, mapping, shape
from shapely import contains_xy

ORIGIN_E = 587042.3982486561
ORIGIN_N = 2851015.7623790684
TO_SURVEY = Transformer.from_crs(26917, 6346, always_xy=True)
TO_LOCAL = Transformer.from_crs(6346, 26917, always_xy=True)
PORTALS = {
    "watson": {
        "cap": [(-4431, -1188), (-4402, -1202)],
        "approach": [(-4439, -1198), (-4407, -1215)],
    },
    "dodge": {
        "cap": [(-4123, -39), (-4108, -66)],
        "approach": [(-4109, -40), (-4101, -56)],
    },
}


def summary(heights):
    if not len(heights):
        return {"n": 0}
    return {
        "n": len(heights),
        **{
            name: round(float(value), 3)
            for name, value in zip(
                ("p10", "p25", "median", "p75", "p90"),
                np.percentile(heights, [10, 25, 50, 75, 90]),
            )
        },
    }


def query_points(window, tile_index, tile_dirs):
    xmin, zmin, xmax, zmax = window.bounds
    east_min, north_min = TO_SURVEY.transform(ORIGIN_E + xmin, ORIGIN_N - zmax)
    east_max, north_max = TO_SURVEY.transform(ORIGIN_E + xmax, ORIGIN_N - zmin)
    requested = box(east_min, north_min, east_max, north_max)
    bounds = laspy.copc.Bounds(
        np.array([east_min, north_min]), np.array([east_max, north_max])
    )
    data = []
    sources = []
    for record in tile_index:
        if not requested.intersects(box(*record.shape.bbox)):
            continue
        tile = next(
            (folder / record.record[0] for folder in tile_dirs if (folder / record.record[0]).is_file()),
            None,
        )
        if tile is None:
            raise FileNotFoundError(record.record[2])
        with laspy.CopcReader.open(tile) as reader:
            points = reader.query(bounds=bounds)
        if len(points):
            east, north = TO_LOCAL.transform(points.x, points.y)
            data.append(
                np.column_stack(
                    (east - ORIGIN_E, ORIGIN_N - north, points.z, points.classification)
                )
            )
            sources.append(record.record[0])
    return np.concatenate(data) if data else np.zeros((0, 4)), sources


def statistics_for_area(geometry, points, classes):
    x, z, height, cls = points.T
    mask = contains_xy(geometry, x, z) & np.isin(cls, classes)
    return summary(height[mask])


def study_berth(line, index, tile_dirs):
    profiles = {}
    middle = line.interpolate(0.5, normalized=True)
    points, sources = query_points(line.buffer(26), index, tile_dirs)
    for near, far in ((0.5, 3.5), (3.5, 6.5), (6.5, 10), (10, 15), (15, 22)):
        area = line.buffer(far, single_sided=True).difference(line.buffer(near, single_sided=True))
        profiles[f"{near}-{far}m"] = statistics_for_area(area, points, (2,))
    return {
        "center_local_xz": [round(middle.x, 2), round(middle.y, 2)],
        "class_2_landward_strips": profiles,
        "source_tiles": sources,
    }


def study_portal(controls, index, tile_dirs):
    cap = LineString(controls["cap"])
    approach = LineString(controls["approach"])
    points, sources = query_points(cap.union(approach).buffer(14), index, tile_dirs)
    cap_stats = {}
    roadway_stats = {}
    for width in (1.5, 2.5, 4):
        cap_area = cap.buffer(width, cap_style="flat")
        roadway_area = approach.buffer(width, cap_style="flat")
        cap_stats[str(width)] = {
            str(cls): statistics_for_area(cap_area, points, (cls,)) for cls in (1, 2, 6)
        }
        roadway_stats[str(width)] = statistics_for_area(roadway_area, points, (2,))
    return {
        "survey_source_tiles": sources,
        "cap_trace_local_xz": controls["cap"],
        "approach_trace_local_xz": controls["approach"],
        "cap_by_half_width_and_class": cap_stats,
        "approach_class_2_by_half_width": roadway_stats,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prior-port-geojson", type=Path, required=True)
    parser.add_argument("--tile-index", type=Path, required=True)
    parser.add_argument("--tile-dir", type=Path, action="append", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    prior = json.loads(args.prior_port_geojson.read_text())
    features = {feature["id"]: feature for feature in prior["features"]}
    index = list(shapefile.Reader(str(args.tile_index)).iterShapeRecords())
    berths = {}
    for number in (4, 5, 6, 8, 9, 10):
        feature_id = f"port-cruise-berth-{number}"
        line = shape(features[feature_id]["geometry"])
        berths[feature_id] = study_berth(line, index, args.tile_dir)
    portals = {
        name: study_portal(controls, index, args.tile_dir)
        for name, controls in PORTALS.items()
    }
    result = {"survey_year": 2021, "datum": "NAVD88", "units": "m", "berths": berths, "portals": portals}
    with args.output.open("x") as file:
        json.dump(result, file, indent=2)
        file.write("\n")


if __name__ == "__main__":
    main()
