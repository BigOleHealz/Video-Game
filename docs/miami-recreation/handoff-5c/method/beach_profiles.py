"""Revise beach transects using the dated shoreline and structure controls."""

import argparse
import csv
import json
from collections import defaultdict
from contextlib import ExitStack
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import Window

from beach_shore_controls import EASTING, NORTHING, NOAA_ORTHO_URL


DEM_CATALOG = "https://www.fisheries.noaa.gov/inport/item/76039"
DEM_DIRECTORY = (
    "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/FL_Miami_Dade_DEM_2021_10339/"
)
TILE_NAMES = (
    "318155O", "318455C", "318455G", "318455K", "318455O", "318755B", "318755C",
)
US_SURVEY_FOOT_M = 1200 / 3937
IMAGE_DATE = "2023-10-21"
DAY_CHECKED = "2026-12-11"
EAST_LIMIT_FLAG = "as_imaged_waterline_no_2023_height"
FLAT_FLAG = "2021_hydroflattened_water_surface"
BUILDING_FLAG = "structure_or_covered_grade"
EXTRA_FIELDS = (
    "prior_surface", "prior_ground_m_navd88", "raw_dem_m_navd88", "ground_status",
    "position_uncertainty_m", "surface_override_source_url", "raw_dem_status",
)


def read_csv(path):
    with path.open(newline="") as source:
        table = csv.DictReader(source)
        return table.fieldnames, list(table)


def open_dems(stack, folders):
    dem = {}
    for name in TILE_NAMES:
        filename = f"DEM_2021_2FT_{name}.tif"
        tile = next((folder / filename for folder in folders if (folder / filename).is_file()), None)
        if tile is None:
            raise FileNotFoundError(filename)
        dem[filename] = stack.enter_context(rasterio.open(tile))
    return dem


def hydroflat(values):
    return abs(values + 1.1) <= 0.00055


def lookup_dem(dems, projection, x, z):
    e, n = projection.transform(EASTING + x, NORTHING - z)
    for filename, source in dems.items():
        bbox = source.bounds
        if not (bbox.left <= e < bbox.right and bbox.bottom < n <= bbox.top):
            continue
        tile_url = DEM_DIRECTORY + filename
        fx, fy = ~source.transform * (e, n)
        col, row = int(np.floor(fx - 0.5)), int(np.floor(fy - 0.5))
        wx, wy = fx - (col + 0.5), fy - (row + 0.5)
        cells = source.read(1, window=Window(col, row, 2, 2), masked=True, boundless=True)
        cells = cells.astype("float64") * US_SURVEY_FOOT_M
        weight = np.asarray([[(1 - wx) * (1 - wy), wx * (1 - wy)], [(1 - wx) * wy, wx * wy]])
        if np.any(np.ma.getmaskarray(cells) & (weight > 0.00001)):
            return "", tile_url, "2021_dem_nodata"
        cell_values = cells.filled(0)
        elevation = f"{np.sum(cell_values * weight):.3f}"
        if np.any(hydroflat(cell_values) & (weight > 0.00001)):
            return elevation, tile_url, FLAT_FLAG
        return elevation, tile_url, "2021_dem_interpolated"
    return "", DEM_CATALOG, "outside_cached_2021_dem_tiles"


def base_revision(row):
    return {
        **row,
        "prior_surface": row["surface"],
        "prior_ground_m_navd88": row["ground_m_navd88"],
        "raw_dem_m_navd88": row["ground_m_navd88"],
        "ground_status": "2021_dem_inherited",
        "raw_dem_status": "2021_dem_inherited",
        "position_uncertainty_m": "",
        "surface_override_source_url": "",
    }


def set_ground_missing(row, reason):
    row.update(ground_m_navd88="", ground_status=reason, uncertainty_m="", basis="withheld")


def set_shore_surface(row, surface, uncertainty):
    row.update(
        surface=surface,
        surface_basis="2023_rgb_nir_coastal_edge",
        imagery_date=IMAGE_DATE,
        imagery_source_url=NOAA_ORTHO_URL,
        position_uncertainty_m=uncertainty,
        surface_override_source_url=NOAA_ORTHO_URL,
    )


def revise_existing(row, structure, shore):
    enriched = base_revision(row)
    x = float(row["x_m"])
    if x >= float(shore["wet_sand_start_x_m"]):
        set_shore_surface(enriched, "wet_sand", shore["wet_sand_start_horizontal_uncertainty_m"])
    elif row["surface"] == "wet_sand":
        set_shore_surface(enriched, "dry_sand", shore["wet_sand_start_horizontal_uncertainty_m"])
    if hydroflat(float(row["ground_m_navd88"])):
        set_ground_missing(enriched, FLAT_FLAG)
        enriched["raw_dem_status"] = FLAT_FLAG

    if structure and float(structure["withhold_x_start_m"]) <= x <= float(structure["withhold_x_end_m"]):
        set_ground_missing(enriched, BUILDING_FLAG)
        enriched.update(
            surface=BUILDING_FLAG,
            surface_basis="2021_lidar_2023_noaa_2025_naip_structure_audit",
            surface_override_source_url=structure["decision_source_url"],
        )
    return enriched


def new_station(template, start_x, x, dem_result):
    raw, source_url, status = dem_result
    row = {
        **template,
        "station_m": f"{x - start_x:.2f}",
        "x_m": f"{x:.2f}",
        "ground_m_navd88": raw,
        "source_url": source_url,
        "basis": "interpolated",
        "confidence": "med",
        "uncertainty_m": "0.25",
        "prior_surface": "",
        "prior_ground_m_navd88": "",
        "raw_dem_m_navd88": raw,
        "ground_status": status,
        "raw_dem_status": status,
    }
    if status != "2021_dem_interpolated":
        set_ground_missing(row, status)
    return row


def revise_profile(old_rows, structure, shore, dems, projection):
    coast = float(shore["waterline_x_m"])
    first, last = old_rows[0], old_rows[-1]
    start_x = float(first["x_m"])
    z = float(first["z_m"])
    updated = []
    terminal = None
    for row in old_rows:
        x = float(row["x_m"])
        if abs(x - coast) <= 0.001:
            terminal = revise_existing(row, structure, shore)
        elif x < coast:
            updated.append(revise_existing(row, structure, shore))

    next_x = float(last["x_m"]) + 2
    while next_x < coast:
        dem_result = lookup_dem(dems, projection, next_x, z)
        added = new_station(last, start_x, next_x, dem_result)
        set_shore_surface(added, "wet_sand", shore["wet_sand_start_horizontal_uncertainty_m"])
        updated.append(added)
        next_x += 2

    if terminal is None:
        dem_result = lookup_dem(dems, projection, coast, z)
        terminal = new_station(last, start_x, coast, dem_result)
    set_shore_surface(terminal, "waterline", shore["waterline_horizontal_uncertainty_m"])
    set_ground_missing(terminal, EAST_LIMIT_FLAG)
    terminal["basis"] = "estimated"
    updated.append(terminal)
    return updated


def review_lines(prior_lines, controls, dems, projection):
    data = json.loads(prior_lines.read_text())
    retained = []
    prior_limit = None
    for feature in data["features"]:
        if feature["properties"]["kind"] == "dry_sand_limit":
            prior_limit = feature["id"]
        else:
            retained.append(feature)
    if prior_limit is None:
        raise ValueError("Missing inherited dry sand limit")

    for kind, key, identifier, uncertainty in (
        ("dry_sand_limit", "wet_sand_start_x_m", "sb-dry_sand_limit-v3-1", 3.0),
        ("as_imaged_waterline", "waterline_x_m", "sb-as-imaged-waterline-v3-1", 2.5),
    ):
        points = [[float(row[key]), float(row["z_m"])] for row in controls]
        old_elevations = []
        for x, z in points:
            raw, _, status = lookup_dem(dems, projection, x, z)
            old_elevations.append(float(raw) if raw and status == "2021_dem_interpolated" else None)
        is_limit = kind == "dry_sand_limit"
        retained.append({
            "type": "Feature",
            "id": identifier,
            "geometry": {"type": "LineString", "coordinates": points},
            "properties": {
                "kind": kind,
                "replaces": prior_limit if is_limit else None,
                "imagery_date": IMAGE_DATE,
                "survey_year": 2021,
                "elevation_m_navd88": old_elevations if is_limit else [None] * len(points),
                "prior_dem_context_m_navd88": old_elevations,
                "profile_ids": [row["profile_id"] for row in controls],
                "basis": "2023_rgb_nir_coastal_edge",
                "confidence": "med",
                "uncertainty_m": uncertainty,
                "elevation_uncertainty_m": 0.25 if is_limit else None,
                "source_url": NOAA_ORTHO_URL,
                "elevation_source_url": DEM_CATALOG,
                "checked_date": DAY_CHECKED,
            },
        })
    data["features"] = retained
    data["metadata"]["notes"] = (
        "Three inherited dune and vegetation features plus revised dry/wet and as-imaged water edges. "
        "The 2023 image conveys a horizontal waterline. Any 2021 DEM context is separate."
    )
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prior_profiles", type=Path)
    parser.add_argument("prior_lines", type=Path)
    parser.add_argument("shore_controls", type=Path)
    parser.add_argument("structure_controls", type=Path)
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--dem-dir", type=Path, action="append", required=True)
    args = parser.parse_args()

    fields, old = read_csv(args.prior_profiles)
    _, controls = read_csv(args.shore_controls)
    _, structures = read_csv(args.structure_controls)
    structures = {row["profile_id"]: row for row in structures}
    profiles = defaultdict(list)
    for row in old:
        profiles[row["profile_id"]].append(row)
    if list(profiles) != [row["profile_id"] for row in controls]:
        raise ValueError("Shore controls and inherited profiles must align one to one")

    projection = Transformer.from_crs(26917, 6438, always_xy=True)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    with ExitStack() as stack:
        dems = open_dems(stack, args.dem_dir)
        with (args.output_dir / "beach-profiles-additions-v3.csv").open("x", newline="") as output:
            writer = csv.DictWriter(output, fieldnames=fields + list(EXTRA_FIELDS), lineterminator="\n")
            writer.writeheader()
            for shore in controls:
                id_ = shore["profile_id"]
                writer.writerows(revise_profile(profiles[id_], structures.get(id_), shore, dems, projection))
        lines = review_lines(args.prior_lines, controls, dems, projection)
        with (args.output_dir / "beach-lines-additions-v3.geojson").open("x") as target:
            json.dump(lines, target, indent=2)
            target.write("\n")


if __name__ == "__main__":
    main()
