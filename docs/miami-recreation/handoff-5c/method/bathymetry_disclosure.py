"""Reproduce the 4c containing-cell residual audit and water-elevation masks."""

import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

import numpy as np
import rasterio


ORIGIN_EASTING = 587042.3982486561
ORIGIN_NORTHING = 2851015.7623790684
OUTLIER_METRES = 1.0
MASK_NODATA = 255
MASKS = {
    "bathymetry-water-above-mhw-v3.tif": (0.047, "Virginia Key MHW proxy, 4c convention"),
    "bathymetry-water-above-1m-navd88-v3.tif": (1.0, "1 m NAVD88"),
}


def sample_holdouts(grid, water, source, holdouts):
    comparisons, excluded = [], []
    with holdouts.open(newline="") as handle:
        for original in csv.DictReader(handle):
            point = dict(original)
            kind = {"published": "NOAA ENC", "measured": "2012 USACE"}[point["basis"]]
            x, z = float(point["x_m"]), float(point["z_m"])
            row, col = source.index(ORIGIN_EASTING + x, ORIGIN_NORTHING - z)
            in_grid = 0 <= row < source.height and 0 <= col < source.width
            record = {
                "sounding_id": point["sounding_id"],
                "sounding_group": kind,
                **{key: point[key] for key in ("x_m", "z_m", "area", "survey_year")},
                "grid_row_0": row,
                "grid_col_0": col,
            }
            if not in_grid or not water[row, col]:
                excluded.append({
                    **record,
                    "status": "masked_cell" if in_grid else "outside_grid",
                    "source_url": point["source_url"],
                })
                continue

            observed = float(point["elevation_m_navd88"])
            elevation = float(grid[row, col])
            residual = elevation - observed
            centre_e, centre_n = source.xy(row, col)
            ys = slice(max(row - 1, 0), row + 2)
            xs = slice(max(col - 1, 0), col + 2)
            nearby_water = water[ys, xs]
            water_elevations = grid[ys, xs][nearby_water].astype("float64")
            comparisons.append({
                **record,
                "cell_center_easting_m": round(centre_e, 6),
                "cell_center_northing_m": round(centre_n, 6),
                "depth_m_positive_down": point["depth_m"],
                "depth_datum": point["depth_datum"],
                "observed_elevation_m_navd88": observed,
                "grid_elevation_m_navd88": elevation,
                "grid_minus_observed_m": residual,
                "absolute_residual_m": abs(residual),
                "containing_cell_above_mhw": int(elevation > 0.047),
                "containing_cell_above_1m_navd88": int(elevation > 1.0),
                "nearby_water_cells_3x3": int(nearby_water.sum()),
                "nearby_masked_cells_3x3": int((~nearby_water).sum()),
                "nearby_water_elevation_range_m_3x3": float(np.ptp(water_elevations)),
                "nearby_min_absolute_residual_m_3x3": float(np.min(np.abs(water_elevations - observed))),
                "source_url": point["source_url"],
                "source_notes": point["notes"],
            })
    return comparisons, excluded


def summarize_residuals(records, excluded):
    residual = np.array([record["grid_minus_observed_m"] for record in records])
    absolute = np.abs(residual)
    return {
        "input_records": len(records) + len(excluded),
        "sampled_records": len(records),
        "excluded_records": len(excluded),
        "mean_signed_residual_m": float(residual.mean()),
        "median_signed_residual_m": float(np.median(residual)),
        "mean_absolute_residual_m": float(absolute.mean()),
        "median_absolute_residual_m": float(np.median(absolute)),
        "p90_absolute_residual_m": float(np.percentile(absolute, 90)),
        "maximum_absolute_residual_m": float(absolute.max()),
        "absolute_residual_at_most_0_5m": int((absolute <= 0.5).sum()),
        "absolute_residual_above_1m": int((absolute > OUTLIER_METRES).sum()),
        "signed_residual_below_minus_1m": int((residual < -OUTLIER_METRES).sum()),
        "signed_residual_above_plus_1m": int((residual > OUTLIER_METRES).sum()),
    }


def has_masked_neighbor(water):
    height, width = water.shape
    masked = np.pad(~water, 1, constant_values=False)
    result = np.zeros_like(water)
    for offset_row, offset_col in ((0, 0), (0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1), (2, 2)):
        result |= masked[offset_row:offset_row + height, offset_col:offset_col + width]
    return result


def save_mask(path, source, water, flagged, threshold, reference):
    profile = source.profile.copy()
    profile.update(dtype="uint8", nodata=MASK_NODATA)
    data = np.where(water, flagged, MASK_NODATA).astype("uint8")
    with rasterio.open(path, "w", **profile) as target:
        target.write(data, 1)
        target.set_band_description(1, "Water cell above the elevation threshold")
        target.update_tags(
            INHERITED_GRID=source.name.split("/")[-1],
            SOURCE_VERTICAL_DATUM="NAVD88 (EPSG:5703)",
            THRESHOLD_M_NAVD88=str(threshold),
            THRESHOLD_REFERENCE=reference,
            THRESHOLD_OPERATOR="strictly greater than",
            FLAG_VALUE="1",
            CLEAR_WATER_VALUE="0",
            NODATA_VALUE=str(MASK_NODATA),
            CHECKED_DATE="2026-12-11",
        )
    with rasterio.open(path) as saved:
        if (
            saved.crs != source.crs or saved.transform != source.transform
            or saved.shape != source.shape or saved.nodata != MASK_NODATA
            or not np.array_equal(saved.read(1), data)
            or not np.array_equal(saved.read_masks(1) != 0, water)
        ):
            raise ValueError(f"Mask validation failed for {path}")


def write_outliers(path, records):
    numbers_to_round = (
        "grid_elevation_m_navd88", "grid_minus_observed_m", "absolute_residual_m",
        "nearby_water_elevation_range_m_3x3", "nearby_min_absolute_residual_m_3x3",
    )
    with path.open("x", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["absolute_residual_rank", *records[0]], lineterminator="\n")
        writer.writeheader()
        for rank, record in enumerate(records, start=1):
            rounded = {key: f"{record[key]:.6f}" for key in numbers_to_round}
            writer.writerow({"absolute_residual_rank": rank, **record, **rounded})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("grid", type=Path)
    parser.add_argument("holdouts", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    csv_name = "bathymetry-holdout-over-1m-v3.csv"
    json_name = "bathymetry-disclosure-summary-v3.json"
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for name in (*MASKS, csv_name, json_name):
        if (args.output_dir / name).exists():
            raise FileExistsError(args.output_dir / name)

    with rasterio.open(args.grid) as source:
        grid = source.read(1)
        water = source.read_masks(1) != 0
        if source.count != 1 or source.crs.to_epsg() != 26917 or not np.isfinite(grid[water]).all():
            raise ValueError("Expected the inherited finite one-band EPSG:26917 bathymetry grid")
        comparisons, excluded = sample_holdouts(grid, water, source, args.holdouts)
        outliers = sorted(
            (point for point in comparisons if point["absolute_residual_m"] > OUTLIER_METRES),
            key=lambda point: (-point["absolute_residual_m"], point["sounding_id"]),
        )
        masked_neighbor = has_masked_neighbor(water)
        masks = {}
        grid_elevation = grid.astype("float64")
        for name, (threshold, reference) in MASKS.items():
            flagged = water & (grid_elevation > threshold)
            save_mask(args.output_dir / name, source, water, flagged, threshold, reference)
            masks[name] = {
                "threshold_m_navd88": threshold,
                "threshold_reference": reference,
                "flagged_water_cells": int(flagged.sum()),
                "flagged_adjacent_to_masked_cell": int((flagged & masked_neighbor).sum()),
            }

        summary = {
            "signed_residual_definition": "Containing-cell grid NAVD88 elevation minus observed NAVD88 elevation",
            "grid_sha256": hashlib.sha256(args.grid.read_bytes()).hexdigest(),
            "holdout_csv_sha256": hashlib.sha256(args.holdouts.read_bytes()).hexdigest(),
            "grid": {
                "width": source.width,
                "height": source.height,
                "horizontal_crs": f"EPSG:{source.crs.to_epsg()}",
                "transform": list(source.transform)[:6],
                "water_cells": int(water.sum()),
                "masked_cells": int((~water).sum()),
            },
            "masks": masks,
            "holdout_statistics": {
                "all": summarize_residuals(comparisons, excluded),
                **{
                    group: summarize_residuals(
                        [point for point in comparisons if point["sounding_group"] == group],
                        [point for point in excluded if point["sounding_group"] == group],
                    )
                    for group in ("NOAA ENC", "2012 USACE")
                },
            },
            "outliers_by_area": dict(sorted(Counter(point["area"] for point in outliers).items())),
            "outlier_neighborhood_context": {
                "nearby_masked_cell": sum(point["nearby_masked_cells_3x3"] > 0 for point in outliers),
                "nearby_water_elevation_range_above_1m": sum(
                    point["nearby_water_elevation_range_m_3x3"] > 1 for point in outliers
                ),
                "nearby_water_cell_within_1m_of_observation": sum(
                    point["nearby_min_absolute_residual_m_3x3"] <= 1 for point in outliers
                ),
                "containing_cell_above_mhw": sum(point["containing_cell_above_mhw"] for point in outliers),
                "containing_cell_above_1m_navd88": sum(
                    point["containing_cell_above_1m_navd88"] for point in outliers
                ),
            },
            "excluded_holdouts": excluded,
        }

    write_outliers(args.output_dir / csv_name, outliers)
    with (args.output_dir / json_name).open("x") as handle:
        handle.write(json.dumps(summary, indent=2) + "\n")


if __name__ == "__main__":
    main()
