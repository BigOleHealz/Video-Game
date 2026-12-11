#!/usr/bin/env python3
"""Convert reviewed NAIP image-crop vertices to the inherited metric frame."""

import argparse
import csv
import json
import math
from pathlib import Path

METADATA_URL = (
    "https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/"
    "fl_m_2508015_se_17_030_20251117"
)
RASTER_URL = (
    "https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/"
    "fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif"
)
FRAME = {
    "crs": "EPSG:26917",
    "utm_origin_easting_m": 587042.3982486561,
    "utm_origin_northing_m": 2851015.7623790684,
    "axes": "x east, z south",
}
CROP_X_M, CROP_Z_M = -2500, 560
CROP_ANGLE_RADIANS = math.radians(2.7)
PIXEL_M = 0.30


def project(column, row):
    cosine = math.cos(CROP_ANGLE_RADIANS)
    sine = math.sin(CROP_ANGLE_RADIANS)
    return [
        round(CROP_X_M + PIXEL_M * (cosine * column - sine * row), 3),
        round(CROP_Z_M + PIXEL_M * (sine * column + cosine * row), 3),
    ]


def build_rows(controls):
    features = []
    seen = set()
    with controls.open(newline="") as handle:
        for record in csv.DictReader(handle):
            identifier = record["observation_id"]
            if identifier in seen:
                raise ValueError(f"Duplicate observation ID: {identifier}")
            seen.add(identifier)
            corners = [project(float(record[f"u{i}_px"]), float(record[f"v{i}_px"]))
                       for i in range(4)]
            features.append({
                "type": "Feature",
                "id": identifier,
                "geometry": {"type": "Polygon", "coordinates": [[*corners, corners[0]]]},
                "properties": {
                    "row_mode": "delta",
                    "kind": "occupied_container_row_segment_observation",
                    "parent_4c_id": "port-container-yard",
                    "observation_date": "2025-11-17",
                    "source_image_url": RASTER_URL,
                    "source_image_metadata_url": METADATA_URL,
                    "source_ground_sample_distance_m": PIXEL_M,
                    "working_horizontal_allowance_m": 4,
                    "operator_block_id": None,
                },
            })
    return {
        "type": "FeatureCollection",
        "metadata": {
            "row_mode": "delta",
            "coordinate_frame": FRAME,
            "observed_row_segments": len(features),
            "area": "PortMiami east cargo yard, open pad west of dense RTG-served stacks",
            "scope": "Visible occupied row segments in the 2025 image. Partial coverage.",
        },
        "features": features,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--controls", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    with args.out.open("x") as handle:
        json.dump(build_rows(args.controls), handle, indent=2)
        handle.write("\n")


if __name__ == "__main__":
    main()
