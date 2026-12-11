#!/usr/bin/env python3
"""Locate reviewed built grade edges from independently identified image lines.

The input controls identify the structure and its approximate trace. The cloud
provides repeat cross-edge support, measured elevations and a conditional local
location bracket. See grade-break-method.md for source assets and caveats.
"""
import argparse
import csv
import json
from pathlib import Path

import laspy
import numpy as np
import shapefile
from pyproj import Transformer

LIDAR = "https://www.fisheries.noaa.gov/inport/item/76028"
TILE_BASE = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/"
IMAGE = {
    "naip": ("2025-11-17", "https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117"),
    "noaa": ("2023-10-21", "https://www.fisheries.noaa.gov/inport/item/71599"),
}
CONTEXT = {
    "key": "https://websites.kw-ic.com/brickellkeymaster/",
    "bayfront": "https://www.bayfrontparkmiami.com/bayfront-park",
    "southp": "https://www.archdaily.com/152230/south-pointe-park-hargreaves-associates",
    "lummus": "https://miamibeach.novusagenda.com/agendapublic/AttachmentViewer.ashx?AttachmentID=45122&ItemID=20841#page=2",
}


def point_sources(controls, index_path, roots, frame):
    """Return relevant class 1, 2 and 6 points in local x, z and NAVD88."""
    base = np.array([frame["utm_origin_easting_m"], frame["utm_origin_northing_m"]])
    to_cloud = Transformer.from_crs(26917, 6346, always_xy=True)
    to_local = Transformer.from_crs(6346, 26917, always_xy=True)
    with shapefile.Reader(str(index_path)) as index:
        catalog = [(r.record[0], r.shape.bbox) for r in index.iterShapeRecords()]
    cached = {}
    for root in roots:
        for path in root.glob("*.copc.laz"):
            cached.setdefault(path.name, path)
    sources = {}
    for row in controls:
        p = np.array([float(row[k]) for k in ("x0", "z0", "x1", "z1")]).reshape(2, 2)
        margin = float(row["search_m"]) + 4.5
        low = np.min(p, axis=0) - margin
        high = np.max(p, axis=0) + margin
        e, n = to_cloud.transform(base[0] + np.array([low[0], high[0]]),
                                  base[1] - np.array([high[1], low[1]]))
        bounds = laspy.copc.Bounds(np.array([e[0], n[0]]), np.array([e[1], n[1]]))
        samples, tiles = [], []
        for tile, (left, bottom, right, top) in catalog:
            if left > e[1] or right < e[0] or bottom > n[1] or top < n[0] or tile not in cached:
                continue
            with laspy.CopcReader.open(cached[tile]) as reader:
                points = reader.query(bounds)
            eligible = np.isin(points.classification, [1, 2, 6])
            if not eligible.any():
                continue
            x, y = to_local.transform(np.asarray(points.x)[eligible], np.asarray(points.y)[eligible])
            z = np.asarray(points.z)[eligible]
            samples.append(np.column_stack([x - base[0], base[1] - y, z, points.classification[eligible]]))
            tiles.append(tile)
        sources[row["grade_id"]] = (p, np.concatenate(samples) if samples else np.empty((0, 4)), tiles)
    return sources


def inspect_station(points, center, tangent, normal, search, dz_min, dz_max, kind, high_side):
    delta = points[:, :2] - center
    along, across = delta @ tangent, delta @ normal
    half_width = 1.3 if kind == "step" else 1.5
    use = (np.abs(along) <= half_width) & (np.abs(across) <= search + 2.2)
    location = across[use]
    height = points[use, 2]
    best = None
    side_band = 0.64 if kind == "step" else 1.50
    for pivot in np.arange(-search, search + .001, .05):
        minus = (location >= pivot - side_band) & (location < pivot - .09)
        plus = (location > pivot + .09) & (location <= pivot + side_band)
        if min(minus.sum(), plus.sum()) < 6:
            continue
        lo = np.median(height[minus])
        hi = np.median(height[plus])
        dz = hi - lo
        if not dz_min <= abs(dz) <= dz_max:
            continue
        if (high_side == "left" and dz <= 0) or (high_side == "right" and dz >= 0):
            continue
        tol = min(.22, max(.045, abs(dz) * .25))
        matched_minus = np.abs(height - lo) <= tol
        matched_plus = np.abs(height - hi) <= tol
        if matched_minus[minus].mean() < .66 or matched_plus[plus].mean() < .66:
            continue
        # The outermost returns of each surface bound the transition in this strip.
        near = np.abs(location - pivot) <= side_band
        shore = location[near & matched_minus]
        inland = location[near & matched_plus]
        q_left = np.quantile(shore, .93)
        q_right = np.quantile(inland, .07)
        gap = q_right - q_left
        if gap < -.13 or gap > .63:
            continue
        split = (q_left + q_right) / 2
        if abs(split) > search:
            continue
        contrast = abs(dz) / (tol + .025)
        match = matched_minus[minus].mean() + matched_plus[plus].mean()
        score = 2.0 * match + contrast - 3.0 * abs(split) - 1.4 * abs(gap)
        if best is None or score > best[0]:
            rising = dz > 0
            best = (score, {
                "offset_m": round(float(split), 3),
                "x_m": round(float(center[0] + normal[0] * split), 3),
                "z_m": round(float(center[1] + normal[1] * split), 3),
                "lower_m_navd88": round(float(min(lo, hi)), 3),
                "upper_m_navd88": round(float(max(lo, hi)), 3),
                "upper_side": "left" if rising else "right",
                "lower_count": int(minus.sum() if rising else plus.sum()),
                "upper_count": int(plus.sum() if rising else minus.sum()),
                "return_gap_m": round(float(gap), 3),
                "relative_half_gap_m": round(float(max(.025, abs(gap) / 2)), 3),
            })
    return None if best is None else best[1]


def inspect_cap(points, center, tangent, normal, search, dz_min, dz_max):
    delta = points[:, :2] - center
    cross = delta @ normal
    use = (np.abs(delta @ tangent) <= 1.00) & (np.abs(cross) <= search + 1.70)
    location, height = cross[use], points[use, 2]
    best = None
    for pivot in np.arange(-search, search + .001, .04):
        cap = np.abs(location - pivot) <= .14
        walk = (location < pivot - .28) & (location > pivot - .98)
        if min(cap.sum(), walk.sum()) < 8:
            continue
        upper, lower = np.median(height[cap]), np.median(height[walk])
        dz = upper - lower
        if not dz_min <= dz <= dz_max:
            continue
        returns = location[(np.abs(height - upper) <= .12) & (np.abs(location - pivot) <= .52)]
        if len(returns) < 10 or np.ptp(returns) > .70:
            continue
        edges = np.quantile(returns, [.05, .95])
        center_offset = float(np.mean(edges))
        cap_fit = np.abs(height[cap] - upper) <= .14
        if cap_fit.mean() < .66:
            continue
        score = dz + 2 * cap_fit.mean() - abs(center_offset) - 2 * abs(center_offset - pivot)
        if best is None or score > best[0]:
            best = (score, {
                "offset_m": round(center_offset, 3),
                "x_m": round(float(center[0] + normal[0] * center_offset), 3),
                "z_m": round(float(center[1] + normal[1] * center_offset), 3),
                "lower_m_navd88": round(float(lower), 3),
                "upper_m_navd88": round(float(upper), 3),
                "upper_side": "cap_centerline",
                "lower_count": int(walk.sum()),
                "upper_count": len(returns),
                "return_gap_m": None,
                "relative_half_gap_m": None,
                "cap_return_width_m_p90": round(float(edges[1] - edges[0]), 3),
            })
    return None if best is None else best[1]


def fit(row, endpoints, points, tiles):
    vector = endpoints[1] - endpoints[0]
    length = np.linalg.norm(vector)
    tangent = vector / length
    normal = np.array([tangent[1], -tangent[0]])
    if length < 3 or len(points) < 30:
        return [], tiles
    count = max(3, int(length / 2.5) + 1)
    spacing = np.linspace(1.25, length - 1.25, count)
    observations = []
    for station in spacing:
        position = endpoints[0] + station * tangent
        ranges = [float(row[k]) for k in ("search_m", "dz_min_m", "dz_max_m")]
        if row["expected_high_side"] == "cap_centerline":
            observation = inspect_cap(points, position, tangent, normal, *ranges)
        else:
            observation = inspect_station(
                points, position, tangent, normal, *ranges,
                row["kind"], row["expected_high_side"],
            )
        if observation:
            observation["station_m"] = round(float(station), 3)
            observations.append(observation)
    return observations, tiles


def features(rows, sources):
    for row in rows:
        if row["screen_status"] != "accepted":
            continue
        obs, tiles = fit(row, *sources[row["grade_id"]])
        # A local profile may be valid even when the whole hand-drawn line is not.
        # Retain only the coherent section selected during image/profile review.
        lo_station, hi_station = (float(row[k]) for k in ("station_from_m", "station_to_m"))
        obs = [o for o in obs if lo_station <= o["station_m"] <= hi_station]
        minimum_stations = int(row["minimum_stations"])
        if len(obs) < minimum_stations:
            raise ValueError(f"{row['grade_id']} has fewer than {minimum_stations} retained stations")
        delta = np.array([o["upper_m_navd88"] - o["lower_m_navd88"] for o in obs])
        high_sides = {o["upper_side"] for o in obs}
        if len(high_sides) != 1 or np.ptp(delta) > .30:
            raise ValueError(f"{row['grade_id']} mixes inconsistent surfaces")
        origin = np.array([[o["x_m"], o["z_m"]] for o in obs])
        residual = np.array([o["offset_m"] for o in obs])
        distances = np.array([o["station_m"] for o in obs])
        is_cap = next(iter(high_sides)) == "cap_centerline"
        # Describe variation of the observed edge about a straight fit separately.
        eq = np.polyfit(distances, residual, 1)
        scatter = max(abs(residual - np.polyval(eq, distances)))
        uncertainty = None if is_cap or len(obs) < 3 else max(
            scatter, *(o["relative_half_gap_m"] for o in obs)
        )
        imagery_date, imagery_url = IMAGE[row["imagery_id"]]
        upper = np.median([o["upper_m_navd88"] for o in obs])
        lower = np.median([o["lower_m_navd88"] for o in obs])
        properties = {
            "grade_id": row["grade_id"],
            "area": row["area"], "kind": row["kind"], "replaces": row["replaces"] or None,
            "upper_m_navd88": round(float(upper), 3), "lower_m_navd88": round(float(lower), 3),
            "median_profile_rise_m": round(float(np.median(delta)), 3),
            "basis": "measured", "confidence": "med" if len(obs) >= 3 else "low",
            "relative_profile_location_uncertainty_m": None if uncertainty is None else round(float(uncertainty), 3),
            "relative_0p15m_target_met": None if uncertainty is None else bool(uncertainty <= .15),
            "edge_alignment_fit_max_residual_m": round(float(scatter), 3),
            "geometry_definition": "wall_cap_centerline" if is_cap else "observed_surface_interface",
            "lidar_horizontal_spec_95pct_m": 1.15,
            "source_url": LIDAR, "lidar_tiles": tiles,
            "imagery_date": imagery_date, "imagery_source_url": imagery_url,
            "context_source_url": CONTEXT[row["context_id"]],
            "survey_year": 2021, "checked_date": "2026-12-11",
            "upper_side_along_feature": next(iter(high_sides)), "profiles": obs,
            "notes": row["notes"],
        }
        yield {
            "type": "Feature", "id": row["grade_id"],
            "geometry": {"type": "LineString", "coordinates": origin.tolist()},
            "properties": properties,
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", required=True, type=Path)
    parser.add_argument("--controls", required=True, type=Path)
    parser.add_argument("--tile-index", required=True, type=Path)
    parser.add_argument("--lidar", required=True, nargs="+", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--screen", type=Path)
    args = parser.parse_args()
    with args.controls.open(newline="") as file:
        rows = list(csv.DictReader(file))
    frame = json.loads(args.baseline.read_text())["metadata"]["coordinate_frame"]
    sources = point_sources(rows, args.tile_index, args.lidar, frame)
    if args.screen:
        screened = {}
        for row in rows:
            stations, tiles = fit(row, *sources[row["grade_id"]])
            screened[row["grade_id"]] = {"tiles": tiles, "profiles": stations}
        with args.screen.open("x") as file:
            json.dump(screened, file, allow_nan=False, indent=2)
            file.write("\n")
    if args.output:
        output = {
            "type": "FeatureCollection",
            "metadata": {
                "coordinate_frame": frame, "vertical_datum": "NAVD88", "source_url": LIDAR,
                "relative_0p15m_target": "Conditional local fit at retained profiles. Absolute horizontal LiDAR specification is ±1.15 m at 95%.",
                "usage": "Additive to handoff-4c. Replace only IDs explicitly linked and see the companion baseline review for geometry to withhold.",
            },
            "features": list(features(rows, sources)),
        }
        with args.output.open("x") as file:
            json.dump(output, file, allow_nan=False, indent=2)
            file.write("\n")


if __name__ == "__main__":
    main()
