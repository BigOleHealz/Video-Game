"""Audit the LiDAR return classes at the two Il Villaggio DEM peaks."""

import argparse
import csv
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer

from beach_shore_controls import EASTING, NORTHING


TILE_URL = (
    "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/"
    "geoid18/10338/20210410_318455C.copc.laz"
)
CLASS_NAME = {
    1: "unclassified",
    2: "ground classification",
    3: "low vegetation",
    4: "medium vegetation",
    5: "high vegetation",
    6: "building",
    7: "low point",
    9: "water",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("structure_controls", type=Path)
    parser.add_argument("copc", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    with args.structure_controls.open(newline="") as controls_file:
        controls = list(csv.DictReader(controls_file))
    local_to_lidar = Transformer.from_crs(26917, 6346, always_xy=True)
    lidar_to_local = Transformer.from_crs(6346, 26917, always_xy=True)

    rows = []
    with laspy.CopcReader.open(args.copc) as lidar:
        for control in controls:
            x0, z0 = float(control["peak_x_m"]), float(control["peak_z_m"])
            e, n = local_to_lidar.transform(EASTING + x0, NORTHING - z0)
            area = laspy.copc.Bounds(np.array([e - 2, n - 2]), np.array([e + 2, n + 2]))
            values = lidar.query(area)
            es, ns = lidar_to_local.transform(np.asarray(values.x), np.asarray(values.y))
            nearby = (np.abs(es - EASTING - x0) <= 1.2) & (np.abs(NORTHING - ns - z0) <= 1.2)
            classes = np.asarray(values.classification)[nearby]
            elevations = np.asarray(values.z)[nearby]
            for code in np.unique(classes):
                samples = elevations[classes == code]
                p10, p50, p90 = np.percentile(samples, [10, 50, 90])
                rows.append({
                    **control,
                    "sample_halfwidth_m": 1.2,
                    "class_code": int(code),
                    "class_name": CLASS_NAME.get(code, "other"),
                    "returns": len(samples),
                    "p10_m_navd88": f"{p10:.3f}",
                    "p50_m_navd88": f"{p50:.3f}",
                    "p90_m_navd88": f"{p90:.3f}",
                    "lidar_source_url": TILE_URL,
                })
    with args.output.open("x", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
