#!/usr/bin/env python3
"""Measure additional 2021 shoreline surfaces from archived NOAA returns."""

import argparse
from collections import defaultdict
from contextlib import ExitStack
import csv
import json
from pathlib import Path
import sys

import laspy
import numpy as np
from pyproj import Transformer
import rasterio
import shapefile
from shapely.geometry import LineString


LIDAR_URL = "https://www.fisheries.noaa.gov/inport/item/76028"
IMAGERY_URL = "https://www.fisheries.noaa.gov/inport/item/71599"
PILOT_TILE = "20210410_318751G.copc.laz"
PILOT_URL = f"https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/{PILOT_TILE}"
HARD = {"vertical_seawall", "bulkhead", "quay"}
AREAS = {
    "venetian", "south-beach-bay", "brickell-key", "miami-river-north",
    "miami-river-south", "brickell-bay-drive", "star", "palm", "hibiscus",
}
MEASURE_ESTIMATES = {"star", "palm", "hibiscus"}
TO_SURVEY = Transformer.from_crs(26917, 6346, always_xy=True)
TO_UTM = Transformer.from_crs(6346, 26917, always_xy=True)
OFFSET = np.arange(-3.0, 3.01, 0.25)
PAD = 8.0
FIELDS = [
    "row_mode", "id", "area", "surface", "status", "value", "unit", "datum",
    "uncertainty_m", "p05_m", "p95_m", "method", "line_length_m",
    "station_start_m", "station_end_m", "stations", "cap_returns",
    "support_length_m", "median_step_m", "baseline_crest_m",
    "local_trace_xz_m", "lidar_tiles", "missing_lidar_tiles", "imagery_tiles",
    "reason", "source_url", "support_source_url", "retrieval_date", "licence",
]


def targets(repo, anchor_path):
    asset = json.loads((repo / "assets/miami/water/seawalls.json").read_text())
    reaches = {}
    for row in asset["segments"]:
        if row["area"] in AREAS and row["type"] in HARD and (
            row.get("crest") is None
            or (row["area"] in MEASURE_ESTIMATES and row.get("crestBasis") == "estimated")
        ):
            reaches[row["id"]] = (row["area"], "hard_wall", LineString(row["pts"]), row.get("crest"))
        if row["area"] == "fisher" and row["type"] == "riprap":
            reaches[row["id"]] = (row["area"], "revetment_surface", LineString(row["pts"]), None)

    for row in csv.DictReader(anchor_path.open(newline="")):
        reaches[row["id"]] = (row["area"], row["surface"], LineString(json.loads(row["local_xz_m"])), None)

    return reaches


def read_clouds(args, reaches, frame):
    files = {}
    for root in args.lidar:
        for path in root.glob("*.copc.laz"):
            if path.is_file():
                files.setdefault(path.name, path)
    groups, nearby, missing = defaultdict(list), defaultdict(set), defaultdict(set)
    keys = list(reaches)
    bounds = np.array([reaches[key][2].bounds for key in keys]) + np.array([-PAD, -PAD, PAD, PAD])
    x0, z0, x1, z1 = bounds.T
    e0, n0 = TO_SURVEY.transform(*frame.local_to_utm(x0, z1))
    e1, n1 = TO_SURVEY.transform(*frame.local_to_utm(x1, z0))
    survey = np.column_stack((e0, n0, e1, n1))
    for tile in shapefile.Reader(str(args.tile_index)).iterShapeRecords():
        west, south, east, north = tile.shape.bbox
        indices = np.flatnonzero((e1 >= west) & (e0 <= east) & (n1 >= south) & (n0 <= north))
        if not indices.size:
            continue
        name = tile.record[0]
        if name not in files:
            for i in indices:
                missing[keys[i]].add(name)
            continue
        with laspy.CopcReader.open(files[name]) as reader:
            points = reader.query(laspy.copc.Bounds(
                survey[indices, :2].min(axis=0), survey[indices, 2:].max(axis=0)
            ))
        klass = np.asarray(points.classification)
        keep = np.isin(klass, [2, 6, 9]) & ~np.asarray(points.withheld, dtype=bool)
        x, z = frame.utm_to_local(*TO_UTM.transform(np.asarray(points.x)[keep], np.asarray(points.y)[keep]))
        pos = np.column_stack((x, z))
        cloud = np.column_stack((pos, np.asarray(points.z)[keep], klass[keep]))
        for i in indices:
            key = keys[i]
            nearby[key].add(name)
            mask = np.all((pos >= bounds[i, :2]) & (pos <= bounds[i, 2:]), axis=1)
            if mask.any():
                groups[key].append(cloud[mask])

    return groups, nearby, missing


def profiles(line, widths):
    if line.length < 6:
        return
    for distance in np.linspace(1.0, line.length - 1.0, max(4, int(line.length / 2) + 1)):
        centre = np.array(line.interpolate(distance).coords[0])
        start = np.array(line.interpolate(distance - 0.9).coords[0])
        end = np.array(line.interpolate(distance + 0.9).coords[0])
        tangent = end - start
        norm = np.linalg.norm(tangent)
        if norm >= 1.5:
            tangent /= norm
            normal = np.array([-tangent[1], tangent[0]])
            yield distance, centre, tangent, widths * normal


def point_groups(cloud, centre, tangent, normal):
    relative = cloud[:, :2] - centre
    select = np.abs(relative @ tangent) <= 0.85
    return relative[select] @ normal, cloud[select, 2], cloud[select, 3]


def step_choices(cloud, line):
    for station, centre, tangent, normal in profiles(line, 1):
        transect, heights, klass = point_groups(cloud, centre, tangent, normal)
        candidates = []
        for facing in (-1, 1):
            for offset in OFFSET:
                across = (transect - offset) * facing
                cap = (across >= 0.06) & (across <= 0.64) & np.isin(klass, [2, 6])
                low = (across >= -1.6) & (across <= -0.22) & np.isin(klass, [2, 9])
                inland = (across >= 0.95) & (across <= 1.9) & (klass == 2)
                if cap.sum() < 5 or low.sum() < 3 or inland.sum() < 4:
                    continue
                cz, lz, iz = heights[cap], heights[low], heights[inland]
                c05, c50, c95 = np.percentile(cz, (5, 50, 95))
                l90 = np.percentile(lz, 90)
                inland_level = np.median(iz)
                if c95 - c05 > 0.20 or c05 - l90 < 0.45:
                    continue
                if not 0.25 <= c50 <= 3.4 or not -0.18 <= c50 - inland_level <= 0.82:
                    continue
                seaward = (across >= -3.4) & (across < -0.22) & (klass != 9)
                if np.any(seaward & (heights >= c50 - 0.11)):
                    continue
                cross = np.median(transect[cap])
                candidates.append((station, centre + cross * normal, normal * facing,
                                   cross, c50, c50 - np.median(lz), cz))
        yield candidates


def coherent_runs(stations):
    for start, choices in enumerate(stations):
        for ref in choices:
            group = [ref]
            for following in stations[start + 1:]:
                consistent = [option for option in following
                              if option[0] - group[-1][0] <= 3.0
                              and option[2] @ ref[2] >= 0.84
                              and abs(option[3] - ref[3]) <= 0.50
                              and abs(option[4] - ref[4]) <= 0.12
                              and abs(option[5] - ref[5]) <= 0.30]
                if not consistent:
                    break
                group.append(min(consistent, key=lambda c: (abs(c[3] - ref[3]), abs(c[4] - ref[4]))))
            span = group[-1][0] - group[0][0]
            if len(group) >= 4 and span >= 5.5 and np.ptp([p[3] for p in group]) <= 0.8:
                pool = np.concatenate([p[6] for p in group])
                if np.percentile(pool, 95) - np.percentile(pool, 5) <= 0.23:
                    yield span, group, pool


def ortho_water_check(group, rasters, frame):
    passed = 0
    checked = 0
    used = set()
    for _, point, normal, *_ in group:
        xy = np.stack([point - 3 * normal, point + 1.2 * normal])
        e, n = TO_SURVEY.transform(*frame.local_to_utm(xy[:, 0], xy[:, 1]))
        for image in rasters:
            if not np.all((e > image.bounds.left) & (e < image.bounds.right)
                          & (n > image.bounds.bottom) & (n < image.bounds.top)):
                continue
            rgbn = list(image.sample(zip(e, n), indexes=(4, 5)))
            water, land = rgbn
            if water[1] != 0 and land[1] != 0:
                checked += 1
                passed += int(int(water[0]) <= 68 and int(land[0]) >= int(water[0]) + 32)
                used.add(Path(image.name).name)
                break

    return checked >= 4 and passed >= 0.75 * len(group), "|".join(sorted(used))


def hard_measure(cloud, line, rasters, frame):
    runs = sorted(coherent_runs(list(step_choices(cloud, line))),
                  key=lambda c: (-c[0], -len(c[1]), abs(np.median([p[3] for p in c[1]]))))
    if not runs:
        return {}, "no consistent class-2/6 cap with low and landward point support at four stations"
    span, group, pool = runs[0]
    q05, q50, q95 = np.percentile(pool, [5, 50, 95])
    pass_image, image_names = ortho_water_check(group, rasters, frame)
    result = {
        "p05_m": round(q05, 3), "p95_m": round(q95, 3), "station_start_m": round(group[0][0], 3),
        "station_end_m": round(group[-1][0], 3), "stations": len(group), "cap_returns": len(pool),
        "support_length_m": round(span, 3), "median_step_m": round(np.median([p[5] for p in group]), 3),
        "local_trace_xz_m": json.dumps([p[1].round(3).tolist() for p in group], separators=(",", ":")),
        "imagery_tiles": image_names,
    }
    if not pass_image:
        return result, "point step found but 2023 RGBN water/land alignment failed or imagery absent"
    result.update(value=round(q50, 3), uncertainty_m=0.35, status="measured_strip")
    return result, ""


def natural_measure(cloud, line):
    picks = []
    for station, centre, tangent, normal in profiles(line, 1):
        across, heights, klass = point_groups(cloud, centre, tangent, normal)
        # Upper ground envelope within a bounded shoreline corridor. An anchor line
        # locates this surface. It does not turn a profile into a rock-crest survey.
        selected = heights[(np.abs(across) <= 3) & (klass == 2)]
        if len(selected) >= 6:
            picks.append((station, centre, float(np.percentile(selected, 90)), len(selected)))
    if len(picks) < 4:
        return {}, "fewer than four class-2 stations in the 3 m shoreline corridor"
    heights = [pick[2] for pick in picks]
    q05, q50, q95 = np.percentile(heights, [5, 50, 95])
    return {
        "value": round(q50, 3), "uncertainty_m": round(max(0.45, q95 - q05), 3),
        "p05_m": round(q05, 3), "p95_m": round(q95, 3), "status": "measured_surface_proxy",
        "station_start_m": round(picks[0][0], 3), "station_end_m": round(picks[-1][0], 3),
        "stations": len(picks), "cap_returns": sum(pick[3] for pick in picks),
        "local_trace_xz_m": json.dumps([p[1].round(3).tolist() for p in picks], separators=(",", ":")),
    }, "upper ground-envelope proxy; no continuous engineered crest claim"


def measure_pilot(roots, frame):
    tile = next(root / PILOT_TILE for root in roots if (root / PILOT_TILE).is_file())
    with laspy.CopcReader.open(tile) as reader:
        points = reader.query(laspy.copc.Bounds([581321.2952, 2850428.2602], [581323.2952, 2850428.7602]))
    levels = np.asarray(points.z)[np.asarray(points.classification) == 2]
    q05, q50, q95 = np.percentile(levels, [5, 50, 95])
    x1, z = frame.utm_to_local(*TO_UTM.transform(581321.2952, 2850428.5102))
    x2, _ = frame.utm_to_local(*TO_UTM.transform(581323.2952, 2850428.5102))
    return {
        "id": "miami-river-south-bank-control", "area": "miami-river-south", "surface": "quay_top",
        "status": "remeasured_control", "value": round(q50, 3), "uncertainty_m": 0.19,
        "p05_m": round(q05, 3), "p95_m": round(q95, 3), "method": "class-2 returns in exact 2.0 m x 0.5 m pilot rectangle",
        "line_length_m": 2, "support_length_m": 2, "cap_returns": len(levels),
        "local_trace_xz_m": json.dumps([[round(x1, 3), round(z, 3)], [round(x2, 3), round(z, 3)]]),
        "lidar_tiles": PILOT_TILE, "source_url": PILOT_URL, "support_source_url": LIDAR_URL,
        "reason": "historic accessible hard-edge surface; report original working bracket 0.9 to 1.2 m NAVD88",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path.cwd())
    parser.add_argument("--tile-index", type=Path, required=True)
    parser.add_argument("--lidar", type=Path, action="append", required=True)
    parser.add_argument("--ortho", type=Path, nargs="+", required=True)
    parser.add_argument("--anchors", type=Path, default=Path(__file__).with_name("shore-anchors.csv"))
    parser.add_argument("--review", type=Path, default=Path(__file__).with_name("ortho-review.csv"))
    parser.add_argument("--retrieval-date", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    sys.path.insert(0, str(args.repo / "tools/miami/py"))
    import frame

    with args.review.open(newline="") as file:
        review = {row["id"]: row for row in csv.DictReader(file)}
    reaches = targets(args.repo, args.anchors)
    clouds, near_tiles, missing_tiles = read_clouds(args, reaches, frame)
    base = {"row_mode": "delta", "status": "unmeasured", "unit": "m", "datum": "NAVD88",
            "source_url": LIDAR_URL, "retrieval_date": args.retrieval_date, "licence": "NOAA CC0"}
    with args.out.open("x", newline="") as result, ExitStack() as stack:
        rasters = [stack.enter_context(rasterio.open(path)) for path in args.ortho]
        writer = csv.DictWriter(result, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerow(base | measure_pilot(args.lidar, frame))
        for key, (area, surface, line, prior) in reaches.items():
            hard = surface == "hard_wall"
            detail = {
                "id": key, "area": area, "surface": surface, "line_length_m": round(line.length, 3),
                "lidar_tiles": "|".join(sorted(near_tiles[key])),
                "missing_lidar_tiles": "|".join(sorted(missing_tiles[key])),
                "baseline_crest_m": prior,
                "method": ("paired class-2/6 wet-facing 2021 step and 2023 NOAA RGBN test"
                           if hard else "class-2 P90 transverse shore strips; P50 of per-strip P90"),
                "support_source_url": IMAGERY_URL,
            }
            if clouds[key] and not missing_tiles[key]:
                cloud = np.concatenate(clouds[key])
                measured, reason = hard_measure(cloud, line, rasters, frame) if hard else natural_measure(cloud, line)
                detail.update(measured, reason=reason)
                if measured.get("status") == "measured_strip":
                    decision = review.get(key, {"decision": "withhold", "reason": "candidate not visually reviewed"})
                    if decision["decision"] == "withhold":
                        detail.pop("value")
                        detail.update(status="unmeasured", reason=decision["reason"])
            else:
                detail.update(reason="no indexed point coverage" if not missing_tiles[key] else "missing one or more indexed tiles")
            if "value" not in detail:
                detail.update(value="unmeasured", uncertainty_m="not available")
            writer.writerow(base | detail)


if __name__ == "__main__":
    main()
