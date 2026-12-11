"""Rebuild the marina position controls and the v4 research register."""

import argparse
import csv
from pathlib import Path

import rasterio
from pyproj import Transformer


ORIGIN_EASTING = 587042.3982486561
ORIGIN_NORTHING = 2851015.7623790684
POSITION_FIELDS = (
    "x_m",
    "z_m",
    "longitude_deg",
    "latitude_deg",
    "grid_scope",
    "distance_outside_grid_m",
)


def read_csv(path):
    with path.open(newline="") as source:
        table = csv.DictReader(source)
        return table.fieldnames, list(table)


def write_csv(path, headers, rows):
    with path.open("x", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=headers, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def locate_controls(controls, grid):
    to_utm = Transformer.from_crs(4326, 26917, always_xy=True)
    to_wgs84 = Transformer.from_crs(26917, 4326, always_xy=True)
    locations = []
    with rasterio.open(grid) as raster:
        if raster.crs.to_epsg() != 26917:
            raise ValueError("The inherited raster must use EPSG:26917")
        bounds = raster.bounds

    for control in controls:
        first = float(control["first"])
        second = float(control["second"])
        if control["input_reference"] == "WGS84_lon_lat":
            lon, lat = first, second
            easting, northing = to_utm.transform(lon, lat)
        elif control["input_reference"] == "local_x_z":
            easting = ORIGIN_EASTING + first
            northing = ORIGIN_NORTHING - second
            lon, lat = to_wgs84.transform(easting, northing)
        else:
            raise ValueError(f"Unknown coordinate type in {control}")

        dx = max(bounds.left - easting, easting - bounds.right, 0)
        dy = max(bounds.bottom - northing, northing - bounds.top, 0)
        inside = bounds.left <= easting < bounds.right and bounds.bottom < northing <= bounds.top
        distance = (dx * dx + dy * dy) ** 0.5
        locations.append({
            **control,
            "x_m": f"{easting - ORIGIN_EASTING:.2f}",
            "z_m": f"{ORIGIN_NORTHING - northing:.2f}",
            "longitude_deg": f"{lon:.7f}",
            "latitude_deg": f"{lat:.7f}",
            "grid_scope": "in_grid" if inside else "off_grid",
            "distance_outside_grid_m": f"{distance:.2f}",
        })
    return locations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prior-register", type=Path, required=True)
    parser.add_argument("--prior-grid", type=Path, required=True)
    parser.add_argument("--location-controls", type=Path, required=True)
    parser.add_argument("--review-fields", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()

    prior_fields, prior_rows = read_csv(args.prior_register)
    location_fields, controls = read_csv(args.location_controls)
    review_fields, reviews = read_csv(args.review_fields)
    locations = locate_controls(controls, args.prior_grid)
    selected_locations = {
        row["marina_id"]: row for row in locations if row["register_use"] in {"primary", "excluded"}
    }

    rows = {row["marina_id"]: row for row in prior_rows}
    for review in reviews:
        marina_id = review["marina_id"]
        row = rows.setdefault(marina_id, {field: "" for field in prior_fields})
        row["prior_position_source_url"] = row["position_source_url"]
        row.update(review)
        loc = selected_locations[marina_id]
        if loc["register_use"] == "excluded":
            row["grid_scope"] = "outside_map_box"
            row["checked_date"] = "2026-12-11"
            continue

        row.update({field: loc[field] for field in POSITION_FIELDS})
        for field in ("position_source_url", "position_basis", "position_role", "position_working_allowance_m"):
            row[field] = loc[field]
        if marina_id in {"hurricane-cove", "river-cove", "river-landing"} and loc["grid_scope"] != "off_grid":
            raise ValueError(f"Upstream control is no longer beyond the prior grid for {marina_id}")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    register_fields = prior_fields + [field for field in review_fields if field not in prior_fields]
    register_fields += [field for field in POSITION_FIELDS if field not in register_fields]
    register_fields += ["position_role", "position_working_allowance_m", "prior_position_source_url"]
    write_csv(args.output_dir / "marinas-additions-v4.csv", register_fields, rows.values())
    write_csv(args.output_dir / "marina-position-controls-v4.csv", location_fields + list(POSITION_FIELDS), locations)


if __name__ == "__main__":
    main()
