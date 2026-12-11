"""Render dated beach imagery and transect controls for local visual inspection."""

import argparse
import csv
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds


EASTING = 587042.3982486561
NORTHING = 2851015.7623790684


def render(source, first_x, last_x, first_z, last_z, scale):
    window = from_bounds(
        EASTING + first_x, NORTHING - last_z, EASTING + last_x, NORTHING - first_z,
        transform=source.transform,
    )
    shape = (round((last_z - first_z) * scale), round((last_x - first_x) * scale))
    return source.read(
        [1, 2, 3, 4], window=window, out_shape=(4, *shape), resampling=Resampling.bilinear,
    )


def grid(draw, x0, z0, width, height, scale, spacing):
    for x in range(round(x0), round(x0 + width / scale)):
        if x % spacing == 0:
            px = round((x - x0) * scale)
            draw.text((px + 1, 3), str(x), fill="yellow", stroke_width=1, stroke_fill="black")
    for z in range(round(z0), round(z0 + height / scale)):
        if z % spacing == 0:
            pz = round((z - z0) * scale)
            draw.text((3, pz + 1), str(z), fill="yellow", stroke_width=1, stroke_fill="black")


def render_profile_panels(source, endpoints, out_dir):
    scale = 6
    panel_width = 560
    panel_height = 112
    for start in range(0, len(endpoints), 10):
        page = Image.new("RGB", (2 * panel_width, 5 * panel_height), "white")
        for index, row in enumerate(endpoints[start:start + 10]):
            x0 = float(row["x_m"]) - 62
            z = float(row["z_m"])
            z0 = z - 7
            bands = render(source, x0, x0 + 92, z0, z0 + 16, scale)
            colour = Image.fromarray(np.moveaxis(bands[:3], 0, 2))
            draw = ImageDraw.Draw(colour)
            grid(draw, x0, z0, colour.width, colour.height, scale, 5)
            y = round((z - z0) * scale)
            for x in range(round(x0), round(x0 + colour.width / scale)):
                if x % 5 == 0:
                    p = round((x - x0) * scale)
                    draw.line((p, y - 4, p, y + 4), fill="#ffd852")
            prior_end = 62 * scale
            draw.line((prior_end - 6, y, prior_end + 6, y), fill="magenta", width=2)
            draw.line((prior_end, y - 6, prior_end, y + 6), fill="magenta", width=2)
            nir = Image.fromarray(np.repeat(bands[3, y:y + 1, :], 10, axis=0))
            colour.paste(nir.convert("RGB"), (0, 86))
            draw.text((2, 14), row["profile_id"], fill="yellow", stroke_width=1, stroke_fill="black")
            page.paste(colour, ((index % 2) * panel_width, (index // 2) * panel_height))
        with (out_dir / f"beach-shore-review-{start // 10 + 1}.jpg").open("xb") as handle:
            page.save(handle, format="JPEG", quality=96)


def render_peak_area(source, label, out_dir):
    x0, z0, x1, z1, scale = 215, -1435, 350, -1320, 6
    bands = render(source, x0, x1, z0, z1, scale)
    colour = Image.fromarray(np.moveaxis(bands[:3], 0, 2))
    draw = ImageDraw.Draw(colour)
    grid(draw, x0, z0, colour.width, colour.height, scale, 10)
    for identifier, x, z in (("sb-40", 271.11, -1350), ("sb-41", 273.71, -1395)):
        px = round((x - x0) * scale)
        py = round((z - z0) * scale)
        draw.ellipse((px - 6, py - 6, px + 6, py + 6), outline="magenta", width=2)
        draw.text((px + 8, py - 7), identifier, fill="yellow", stroke_width=1, stroke_fill="black")
        draw.line((px - 245, py, px - 10, py), fill="yellow", width=1)
    with (out_dir / f"beach-peak-review-{label}.jpg").open("xb") as handle:
        colour.save(handle, format="JPEG", quality=96)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profiles", type=Path)
    parser.add_argument("noaa_ortho", type=Path)
    parser.add_argument("out_dir", type=Path)
    parser.add_argument("--naip-ortho", type=Path)
    args = parser.parse_args()

    endpoints = {}
    with args.profiles.open(newline="") as handle:
        for row in csv.DictReader(handle):
            endpoints[row["profile_id"]] = row

    args.out_dir.mkdir(parents=True, exist_ok=True)
    with rasterio.open(args.noaa_ortho) as imagery:
        with WarpedVRT(imagery, crs="EPSG:26917") as projected:
            render_profile_panels(projected, list(endpoints.values()), args.out_dir)
            render_peak_area(projected, "2023-noaa", args.out_dir)
    if args.naip_ortho is not None:
        with rasterio.open(args.naip_ortho) as imagery:
            with WarpedVRT(imagery, crs="EPSG:26917") as projected:
                render_peak_area(projected, "2025-naip", args.out_dir)


if __name__ == "__main__":
    main()
