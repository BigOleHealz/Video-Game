#!/usr/bin/env python3
"""Review the visually distinct inboard Brickell Key cap above the intertidal toe."""
import argparse
import json
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from shapely.geometry import shape

from seawall_crests import (
    DATE, LIDAR, NOAA_ORTHO, OFFSET, FlippedTransform, band_info, crop,
    image_reaches, pool_tiles,
)


def cap_pixels(profiles):
    """Find narrow bright ridges consistent across stations along this reach."""
    _, _, nir, _ = band_info(profiles.reshape(-1, 4))
    nir = nir.reshape(profiles.shape[:2])
    landward = 1 if np.median(nir[:, -15:]) > np.median(nir[:, :15]) else -1
    choices = []
    for profile in profiles:
        gray, chroma, _, ndvi = band_info(profile)
        ridges = {}
        for i, offset in enumerate(OFFSET):
            if not 0.8 < offset * landward < 6.05:
                continue
            light = np.median(gray[i - 1:i + 2])
            shoulders = max(np.median(gray[i - 5:i - 3]), np.median(gray[i + 4:i + 6]))
            prominence = light - shoulders
            if light >= 95 and prominence >= 8 and chroma[i] <= 34 and ndvi[i] < .20:
                ridges[i] = light + 1.4 * prominence
        choices.append(ridges)
    candidates = sorted({i for ridges in choices for i in ridges})
    if not candidates:
        return None
    alignments = [
        [max((i for i in ridges if abs(i - center) <= 4),
             key=lambda i: ridges[i] - 6 * abs(i - center), default=None)
         for ridges in choices]
        for center in candidates
    ]
    picks = max(alignments, key=lambda selected: (
        sum(index is not None for index in selected),
        sum(row[i] for row, i in zip(choices, selected) if i is not None),
    ))
    return picks if sum(i is not None for i in picks) >= 3 else None


def measure(detail, groups):
    picks = cap_pixels(detail["pixels"]) if detail["pixels"] is not None else None
    if not picks or not groups:
        return {}
    observations = []
    for (centre, tangent, across), pick in zip(detail["axes"], picks):
        if pick is None:
            continue
        xy = centre + across * OFFSET[pick]
        samples = []
        tiles = []
        for tile, points in groups:
            distances = points[:, :2] - xy
            near = (abs(distances @ tangent) <= 1.15) & (abs(distances @ across) <= .34)
            if near.any():
                samples.extend(points[near, 2])
                tiles.append(tile)
        if len(samples) < 9:
            continue
        lo, median, hi = np.percentile(samples, [5, 50, 95])
        if not .45 <= median <= 3.0 or hi - lo > .15:
            continue
        observations.append({
            "x": round(float(xy[0]), 2), "z": round(float(xy[1]), 2),
            "height": round(float(median), 3), "p05": round(float(lo), 3),
            "p95": round(float(hi), 3), "n": len(samples), "tiles": tiles,
            "offset_m": round(float(OFFSET[pick]), 2),
        })
    if len(observations) < 2:
        return {}
    heights = [sample["height"] for sample in observations]
    if max(heights) - min(heights) > .12:
        return {}
    representative = min(observations, key=lambda sample: abs(sample["height"] - np.median(heights)))
    return {"observations": observations, "representative": representative}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("tile_index", type=Path)
    parser.add_argument("ortho", type=Path)
    parser.add_argument("--lidar", nargs="+", type=Path, required=True)
    parser.add_argument("--review-dir", type=Path)
    parser.add_argument("--selected", type=Path, help="Text file of visually adjudicated 4c IDs")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    data = json.loads(args.baseline.read_text())
    frame = data["metadata"]["coordinate_frame"]
    origin = np.array([frame["utm_origin_easting_m"], frame["utm_origin_northing_m"]])
    features = [
        f for f in data["features"]
        if f["id"].startswith(("4c-brickell-key-010-", "4c-brickell-key-034-"))
        and f["properties"]["crest_m_navd88"] is None
    ]
    midpoints = np.array([
        shape(f["geometry"]).interpolate(.5, normalized=True).coords[0] for f in features
    ])
    pools = pool_tiles(midpoints * [1, -1], args.tile_index, args.lidar, origin)
    results = {}
    with rasterio.open(args.ortho) as ortho:
        transform = Transformer.from_crs("EPSG:26917", ortho.crs, always_xy=True)
        if args.review_dir:
            args.review_dir.mkdir(parents=True, exist_ok=True)
        for feature, groups in zip(features, pools):
            detail = image_reaches(feature, origin * [1, -1],
                                   [(ortho, NOAA_ORTHO, "2023-10-21", FlippedTransform(transform))])
            result = measure(detail, groups)
            if result:
                results[feature["id"]] = result
                if args.review_dir:
                    detail["transform"] = transform
                    crop(detail, origin, feature, result).save(args.review_dir / (feature["id"] + ".jpg"))
    if args.selected is None:
        print("\n".join(results))
        return
    selected = set(args.selected.read_text().splitlines())
    if selected - results.keys():
        raise ValueError(f"Selected reaches missing usable data: {sorted(selected - results.keys())}")
    output = {"type": "FeatureCollection", "metadata": {
        "coordinate_frame": frame, "vertical_datum": "NAVD88",
        "checked_date": DATE, "schema": "Brickell Key landward coping point controls",
    }, "features": []}
    for old_id, result in results.items():
        if old_id not in selected:
            continue
        point = result["representative"]
        new_id = old_id.replace("4c-", "5c-") + "-inboard"
        output["features"].append({
            "type": "Feature", "id": new_id,
            "geometry": {"type": "Point", "coordinates": [point["x"], point["z"]]},
            "properties": {
                "control_id": new_id, "related_4c_edge_id": old_id,
                "crest_m_navd88": point["height"], "p05_m": point["p05"], "p95_m": point["p95"],
                "crest_points": point["n"], "samples": result["observations"],
                "basis": "measured", "confidence": "med", "vertical_uncertainty_m_estimated": .15,
                "survey_year": 2021, "source_url": LIDAR, "imagery_source_url": NOAA_ORTHO,
                "imagery_date": "2023-10-21", "checked_date": DATE,
                "notes": "Landward cap above shoreline toe. Use as a separate crest control at the measured point.",
            },
        })
    with args.output.open("x") as stream:
        json.dump(output, stream, allow_nan=False, indent=2)
        stream.write("\n")


if __name__ == "__main__":
    main()
