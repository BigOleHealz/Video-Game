"""Sample Panorama Tower's high roof cluster in two NOAA 2021 COPC LAZ tiles.

Usage: python measure-noaa-panorama-roof.py county-utm.json tile-N.copc.laz tile-O.copc.laz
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


def pct(values, values_at=(5, 25, 50, 75, 90, 95, 99)):
    return {f"p{p:02}": round(float(np.percentile(values, p)), 3) for p in values_at}


def main():
    polygon_path, *tile_paths = sys.argv[1:]
    if len(tile_paths) != 2:
        raise ValueError("Expected the two NOAA tiles overlapping Panorama's county polygon")
    features = json.loads(Path(polygon_path).read_text())["features"]
    feature = next(f for f in features if f["attributes"]["OBJECTID"] == 342487)
    transform = Transformer.from_crs(26917, 6346, always_xy=True)
    rings = []
    for ring in feature["geometry"]["rings"]:
        x, y = transform.transform(*zip(*ring))
        rings.append(np.column_stack((x, y)))
    vertices = np.vstack(rings)
    low, high = vertices.min(axis=0) - 15, vertices.max(axis=0) + 15

    roof, roof_strict, ground, ground_strict, unclassified_high = [], [], [], [], []
    class6_bands = {"50to60": 0, "140to150": 0, "150to240": 0, "atleast240": 0}
    tile_counts = {}
    for tile_path in tile_paths:
        with laspy.open(tile_path) as reader:
            crs = str(reader.header.parse_crs())
            if "NAVD88" not in crs or "NAD83(2011)" not in crs:
                raise ValueError("Unexpected NOAA LAZ CRS/vertical datum")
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
                class6_bands["50to60"] += int(np.count_nonzero(building & (z >= 50) & (z < 60)))
                class6_bands["140to150"] += int(np.count_nonzero(building & (z >= 140) & (z < 150)))
                class6_bands["150to240"] += int(np.count_nonzero(building & (z >= 150) & (z < 240)))
                class6_bands["atleast240"] += int(np.count_nonzero(building & (z >= 240)))
                # There is a broad low roof near 57 m and a separate tower
                # cluster above 240 m. The 200 m cut falls in the empty gap.
                tower = (code == 6) & inside & (z >= 200)
                roof.append(np.column_stack((x[tower & (distance >= 2)], y[tower & (distance >= 2)], z[tower & (distance >= 2)])))
                roof_strict.append(z[tower & (distance >= 3)])
                ground.append(z[(code == 2) & ~inside & (distance >= 3) & (distance <= 12)])
                ground_strict.append(z[(code == 2) & ~inside & (distance >= 5) & (distance <= 10)])
                unclassified_high.append(z[(code == 1) & inside & (z >= 255)])

    roof = np.concatenate(roof)
    roof_strict = np.concatenate(roof_strict)
    ground = np.concatenate(ground)
    ground_strict = np.concatenate(ground_strict)
    unclassified_high = np.concatenate(unclassified_high)
    if not len(roof) or not len(ground):
        raise ValueError("Missing tower-roof or nearby-ground points")
    output = {
        "object_id": 342487,
        "tile_point_counts": tile_counts,
        "class6_vertical_bands": class6_bands,
        "high_roof_class6_n": int(len(roof)),
        "high_roof_z_navd88_m": pct(roof[:, 2]),
        "high_roof_xy_bounds_epsg6346_m": [round(float(v), 2) for v in (*roof[:, :2].min(axis=0), *roof[:, :2].max(axis=0))],
        "ground_class2_n": int(len(ground)),
        "ground_z_navd88_m": pct(ground),
        "roof_p90_minus_ground_p50_m": round(float(np.percentile(roof[:, 2], 90) - np.median(ground)), 3),
        "roof_p95_minus_ground_p50_m": round(float(np.percentile(roof[:, 2], 95) - np.median(ground)), 3),
        "sensitivity_inset3_ground5to10_m": round(float(np.percentile(roof_strict, 90) - np.median(ground_strict)), 3),
        "class1_above255_n": int(len(unclassified_high)),
        "class1_above255_z_max_navd88_m": round(float(unclassified_high.max()), 3) if len(unclassified_high) else None,
    }
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
