"""Measure a classified NOAA LAZ roof over a county building polygon.

Usage: python measure-noaa-roof.py county-utm.json noaa.copc.laz 40306
Dependencies: laspy, lazrs, numpy, pyproj. Outputs a JSON summary on stdout.
"""

import json
import sys
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer


def inside_polygon(x, y, rings):
    inside = np.zeros(len(x), dtype=bool)
    for ring in rings:
        for (ax, ay), (bx, by) in zip(ring[:-1], ring[1:]):
            crosses = (ay > y) != (by > y)
            xcut = (bx - ax) * (y - ay) / (by - ay + 1e-100) + ax
            inside ^= crosses & (x < xcut)
    return inside


def distance_to_edges(x, y, rings):
    squared = np.full(len(x), np.inf)
    for ring in rings:
        for (ax, ay), (bx, by) in zip(ring[:-1], ring[1:]):
            vx, vy = bx - ax, by - ay
            t = np.clip(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy), 0, 1)
            squared = np.minimum(squared, (x - ax - t * vx) ** 2 + (y - ay - t * vy) ** 2)
    return np.sqrt(squared)


def percentiles(values):
    return {
        "count": int(len(values)),
        **{f"p{p:02}": round(float(np.percentile(values, p)), 3) for p in (5, 10, 25, 50, 75, 90, 95, 99)},
    }


def main():
    feature_path, laz_path, object_id = sys.argv[1:4]
    features = json.loads(Path(feature_path).read_text())["features"]
    feature = next(f for f in features if f["attributes"]["OBJECTID"] == int(object_id))
    transform = Transformer.from_crs(26917, 6346, always_xy=True)
    rings = []
    for ring in feature["geometry"]["rings"]:
        x, y = transform.transform(*zip(*ring))
        rings.append(np.column_stack((x, y)))
    vertices = np.vstack(rings)
    xmin, ymin = vertices.min(axis=0) - 15
    xmax, ymax = vertices.max(axis=0) + 15

    roof, ground, roof_strict, ground_strict = [], [], [], []
    with laspy.open(laz_path) as reader:
        crs = str(reader.header.parse_crs())
        if "NAVD88" not in crs or "NAD83(2011)" not in crs:
            raise ValueError("Unexpected NOAA LAZ CRS/vertical datum; inspect before measuring")
        point_count = reader.header.point_count
        for chunk in reader.chunk_iterator(1_000_000):
            x, y = np.asarray(chunk.x), np.asarray(chunk.y)
            nearby = (x >= xmin) & (x <= xmax) & (y >= ymin) & (y <= ymax)
            if not np.any(nearby):
                continue
            x, y = x[nearby], y[nearby]
            z = np.asarray(chunk.z)[nearby]
            code = np.asarray(chunk.classification)[nearby]
            inside = inside_polygon(x, y, rings)
            distance = distance_to_edges(x, y, rings)
            roof.append(z[(code == 6) & inside & (distance >= 2)])
            ground.append(z[(code == 2) & ~inside & (distance >= 3) & (distance <= 12)])
            roof_strict.append(z[(code == 6) & inside & (distance >= 3)])
            ground_strict.append(z[(code == 2) & ~inside & (distance >= 5) & (distance <= 10)])

    roof = np.concatenate(roof)
    ground = np.concatenate(ground)
    roof_strict = np.concatenate(roof_strict)
    ground_strict = np.concatenate(ground_strict)
    if not len(roof) or not len(ground):
        raise ValueError("Missing classified roof or ground points in selected tile")
    print(json.dumps({
        "object_id": int(object_id),
        "tile_points": point_count,
        "roof_class6_inside_inset2m_navd88_m": percentiles(roof),
        "ground_class2_outside_3to12m_navd88_m": percentiles(ground),
        "roof_p90_minus_ground_p50_m": round(float(np.percentile(roof, 90) - np.median(ground)), 3),
        "sensitivity_roof_inset3m_ground_5to10m_m": round(float(np.percentile(roof_strict, 90) - np.median(ground_strict)), 3),
    }, indent=2))


if __name__ == "__main__":
    main()
