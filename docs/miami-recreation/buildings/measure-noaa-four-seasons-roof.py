"""Sample Four Seasons Miami's upper roof tier from NOAA 2021 LAZ tiles.

Usage: python measure-noaa-four-seasons-roof.py county-utm.json B.laz F.laz G.laz C.laz
Dependencies: laspy, lazrs, numpy, pyproj. Prints JSON on stdout.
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


def pct(values):
    return {f"p{p:02}": round(float(np.percentile(values, p)), 3) for p in (5, 25, 50, 75, 90, 95, 99)}


def main():
    polygon_path, *tile_paths = sys.argv[1:]
    if len(tile_paths) != 4:
        raise ValueError("Expected all four NOAA tiles overlapping the county complex polygon")
    features = json.loads(Path(polygon_path).read_text())["features"]
    feature = next(f for f in features if f["attributes"]["OBJECTID"] == 528613)
    transform = Transformer.from_crs(26917, 6346, always_xy=True)
    rings = []
    for ring in feature["geometry"]["rings"]:
        x, y = transform.transform(*zip(*ring))
        rings.append(np.column_stack((x, y)))
    vertices = np.vstack(rings)
    low, high = vertices.min(axis=0) - 15, vertices.max(axis=0) + 15

    roof, roof_strict, ground, ground_strict, high_unclassified = [], [], [], [], []
    tile_counts = {}
    class6_bands = {"20to30": 0, "50to70": 0, "70to220": 0, "220to230": 0, "230to235": 0, "235to240": 0}
    for tile_path in tile_paths:
        with laspy.open(tile_path) as reader:
            crs = str(reader.header.parse_crs())
            if "NAVD88" not in crs or "NAD83(2011)" not in crs:
                raise ValueError("Unexpected NOAA CRS/vertical datum")
            tile_counts[Path(tile_path).name] = reader.header.point_count
            for chunk in reader.chunk_iterator(1_000_000):
                x, y = np.asarray(chunk.x), np.asarray(chunk.y)
                nearby = (x >= low[0]) & (x <= high[0]) & (y >= low[1]) & (y <= high[1])
                if not np.any(nearby):
                    continue
                x, y = x[nearby], y[nearby]
                z = np.asarray(chunk.z)[nearby]
                code = np.asarray(chunk.classification)[nearby]
                inside = inside_polygon(x, y, rings)
                distance = distance_to_edges(x, y, rings)
                building = (code == 6) & inside & (distance >= 2)
                for key, lo, hi in (("20to30", 20, 30), ("50to70", 50, 70), ("70to220", 70, 220), ("220to230", 220, 230), ("230to235", 230, 235), ("235to240", 235, 240)):
                    class6_bands[key] += int(np.count_nonzero(building & (z >= lo) & (z < hi)))
                roof.append(np.column_stack((x[building & (z >= 220)], y[building & (z >= 220)], z[building & (z >= 220)])))
                roof_strict.append(z[(code == 6) & inside & (distance >= 3) & (z >= 235)])
                ground.append(z[(code == 2) & ~inside & (distance >= 3) & (distance <= 12)])
                ground_strict.append(z[(code == 2) & ~inside & (distance >= 5) & (distance <= 10)])
                high_unclassified.append(z[(code == 1) & inside & (z >= 240)])

    roof = np.concatenate(roof)
    roof_strict = np.concatenate(roof_strict)
    ground = np.concatenate(ground)
    ground_strict = np.concatenate(ground_strict)
    high_unclassified = np.concatenate(high_unclassified)
    if not len(roof) or not len(ground):
        raise ValueError("Missing classified roof or nearby ground points")
    top = roof[roof[:, 2] >= 235]
    if not len(top):
        raise ValueError("No high roof tier found")
    output = {
        "object_id": 528613,
        "tile_point_counts": tile_counts,
        "class6_vertical_bands": class6_bands,
        "tower_roof_class6_n": int(len(roof)),
        "tower_roof_class6_navd88_m": pct(roof[:, 2]),
        "tower_roof_xy_bounds_epsg6346_m": [round(float(v), 2) for v in (*roof[:, :2].min(axis=0), *roof[:, :2].max(axis=0))],
        "upper_roof_tier_class6_z_atleast235_n": int(len(top)),
        "upper_roof_tier_navd88_m": pct(top[:, 2]),
        "ground_class2_n": int(len(ground)),
        "ground_navd88_m": pct(ground),
        "upper_tier_p90_minus_ground_p50_m": round(float(np.percentile(top[:, 2], 90) - np.median(ground)), 3),
        "upper_tier_p95_minus_ground_p50_m": round(float(np.percentile(top[:, 2], 95) - np.median(ground)), 3),
        "sensitivity_threshold234_m": round(float(np.percentile(roof[roof[:, 2] >= 234, 2], 90) - np.median(ground)), 3),
        "sensitivity_threshold236_m": round(float(np.percentile(roof[roof[:, 2] >= 236, 2], 90) - np.median(ground)), 3),
        "sensitivity_inset3_ground5to10_m": round(float(np.percentile(roof_strict, 90) - np.median(ground_strict)), 3),
        "class1_above240_n": int(len(high_unclassified)),
        "class1_above240_max_navd88_m": round(float(high_unclassified.max()), 3) if len(high_unclassified) else None,
    }
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
