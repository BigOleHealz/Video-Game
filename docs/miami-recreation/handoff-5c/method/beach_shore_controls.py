"""Measure October 2023 wet-sand and water edges on the inherited transects."""

import argparse
import csv
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds


EASTING = 587042.3982486561
NORTHING = 2851015.7623790684
PIXEL_STEP = 0.25
OFFSETS = np.arange(-44, 29, PIXEL_STEP)
NOAA_ORTHO_URL = (
    "https://coastalimagery.blob.core.windows.net/digitalcoast/"
    "MiamiFL_RGBN_2023_9996/585000e2853000n.tif"
)
NAIP_ORTHO_URL = (
    "https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/"
    "fl_m_2508015_se_17_030_20251117"
)


def shore_signal(ortho, x, z):
    window = from_bounds(
        EASTING + x + OFFSETS[0] - PIXEL_STEP / 2,
        NORTHING - z - 1.375,
        EASTING + x + OFFSETS[-1] + PIXEL_STEP / 2,
        NORTHING - z + 1.375,
        transform=ortho.transform,
    )
    source = ortho.read(
        [1, 2, 3, 4], window=window, out_shape=(4, 11, len(OFFSETS)), masked=True,
        resampling=Resampling.bilinear,
    )
    samples = np.ma.median(source, axis=1)
    if np.any(np.ma.getmaskarray(samples)):
        raise ValueError(f"Orthophoto has incomplete coastal coverage at {x}, {z}")
    kernel = np.ones(5) / 5
    return np.asarray([np.convolve(band, kernel, mode="same") for band in samples])


def contact_index(signal, fraction, local_ortho, require_aqua=True):
    red, green, _, nir = signal
    if local_ortho == "noaa":
        land_bounds = (-25, -6)
        water_bounds = (8, 15)
        search_bounds = (-8, 8)
    else:
        land_bounds = (-33, -21)
        water_bounds = (21, 26)
        search_bounds = (-22, 21)

    land = np.median(nir[(OFFSETS >= land_bounds[0]) & (OFFSETS <= land_bounds[1])])
    water = np.median(nir[(OFFSETS >= water_bounds[0]) & (OFFSETS <= water_bounds[1])])
    if land - water < 50:
        raise ValueError(f"Water and land infrared signals too similar for {local_ortho}")
    cutoff = water + fraction * (land - water)
    support_threshold = water + (fraction + 0.08) * (land - water)
    candidates = np.flatnonzero(
        (OFFSETS > search_bounds[0]) & (OFFSETS < search_bounds[1])
        & (nir < cutoff) & ((green > red) | (not require_aqua))
    )
    return next(
        (i for i in candidates if np.all(nir[i:i + 8] < support_threshold)),
        None,
    )


def wet_edge_index(signal, contact):
    red = signal[0]
    at = OFFSETS[contact]
    dry_reference = np.percentile(red[(OFFSETS > at - 27) & (OFFSETS < at - 7)], 55)
    exposed_sand = np.flatnonzero(
        (OFFSETS >= at - 15) & (OFFSETS <= at - 1) & (red > dry_reference - 9)
    )
    if not len(exposed_sand):
        raise ValueError(f"No dry-sand reference near water edge at offset {at}")
    return exposed_sand[-1] + 1


def shore_observations(prior_profiles, noaa, naip):
    latest = {}
    with prior_profiles.open(newline="") as source:
        for row in csv.DictReader(source):
            latest[row["profile_id"]] = row

    controls = []
    for row in latest.values():
        x, z = float(row["x_m"]), float(row["z_m"])
        source = shore_signal(noaa, x, z)
        contact = contact_index(source, 0.32, "noaa")
        alternate_indices = [contact_index(source, fraction, "noaa", require_aqua=False) for fraction in (0.24, 0.40)]
        if contact is None or None in alternate_indices:
            raise ValueError(f"No clear 2023 contact on {row['profile_id']}")
        inland = wet_edge_index(source, contact)
        newer = contact_index(shore_signal(naip, x, z), 0.32, "naip")
        trim_note = ""
        if newer is None:
            trim_note = "2025 water contact unresolved inside search strip."
        controls.append({
            "profile_id": row["profile_id"],
            "street": row["street"],
            "z_m": row["z_m"],
            "prior_end_x_m": row["x_m"],
            "prior_end_m_navd88": row["ground_m_navd88"],
            "wet_sand_start_x_m": f"{x + OFFSETS[inland]:.2f}",
            "waterline_x_m": f"{x + OFFSETS[contact]:.2f}",
            "end_shift_m": f"{OFFSETS[contact]:.2f}",
            "wet_sand_band_width_m": f"{OFFSETS[contact] - OFFSETS[inland]:.2f}",
            "waterline_threshold_envelope_m": f"{abs(np.diff(OFFSETS[alternate_indices])[0]):.2f}",
            "waterline_horizontal_uncertainty_m": 2.5,
            "wet_sand_start_horizontal_uncertainty_m": 3.0,
            "imagery_date": "2023-10-21",
            "imagery_source_url": NOAA_ORTHO_URL,
            "later_waterline_x_m": f"{x + OFFSETS[newer]:.2f}" if newer is not None else "",
            "later_minus_2023_x_m": f"{OFFSETS[newer] - OFFSETS[contact]:.2f}" if newer is not None else "",
            "later_imagery_date": "2025-11-17",
            "later_imagery_source_url": NAIP_ORTHO_URL,
            "notes": trim_note,
        })
    return controls


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prior_profiles", type=Path)
    parser.add_argument("noaa_ortho", type=Path)
    parser.add_argument("naip_ortho", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    with rasterio.open(args.noaa_ortho) as old_source, rasterio.open(args.naip_ortho) as new_source:
        with WarpedVRT(old_source, crs="EPSG:26917") as old, WarpedVRT(new_source, crs="EPSG:26917") as new:
            rows = shore_observations(args.prior_profiles, old, new)
    with args.output.open("x", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
