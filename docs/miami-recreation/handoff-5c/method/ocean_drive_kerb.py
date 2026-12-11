"""Review the park-side Ocean Drive kerb against the inherited beach stations."""

import argparse
import csv
from contextlib import ExitStack
from pathlib import Path

import rasterio
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds


ORIGIN_EASTING = 587042.3982486561
ORIGIN_NORTHING = 2851015.7623790684
NOAA_URL = "https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif"
NAIP_URL = "https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117"
SCALE = 8
X_HALF_WIDTH = 20
Z_HALF_WIDTH = 5


def read_controls(path):
    with path.open(newline="") as source:
        return list(csv.DictReader(source))


def review_crops(stations, noaa_path, naip_path, out):
    out.mkdir(exist_ok=True, parents=True)
    width = 2 * X_HALF_WIDTH * SCALE
    height = 2 * Z_HALF_WIDTH * SCALE
    stride = 2 * height + 45
    with ExitStack() as stack:
        ortho_sources = [
            stack.enter_context(rasterio.open(path))
            for path in (noaa_path, naip_path)
        ]
        rasters = [
            stack.enter_context(WarpedVRT(source, crs="EPSG:26917", resampling=Resampling.bilinear))
            for source in ortho_sources
        ]
        for offset in range(0, len(stations), 12):
            batch = stations[offset:offset + 12]
            sheet = Image.new("RGB", (3 * width, 4 * stride), "white")
            draw = ImageDraw.Draw(sheet)
            for index, station in enumerate(batch):
                left = index % 3 * width
                top = index // 3 * stride
                x = float(station["x_m"])
                z = float(station["z_m"])
                bounds = (
                    ORIGIN_EASTING + x - X_HALF_WIDTH,
                    ORIGIN_NORTHING - z - Z_HALF_WIDTH,
                    ORIGIN_EASTING + x + X_HALF_WIDTH,
                    ORIGIN_NORTHING - z + Z_HALF_WIDTH,
                )
                draw.text((left + 4, top + 2), f"{station['profile_id']} {station['street']} x {x}, z {z}", fill="black")
                for n, raster in enumerate(rasters):
                    panel_top = top + 20 + n * (height + 12)
                    window = from_bounds(*bounds, transform=raster.transform)
                    pixels = raster.read(
                        [1, 2, 3], window=window, out_shape=(3, height, width),
                        resampling=Resampling.bilinear,
                    )
                    sheet.paste(Image.fromarray(pixels.transpose(1, 2, 0)), (left, panel_top))
                    draw.text((left + 3, panel_top + 2), ("2023", "2025")[n], fill="white",
                              stroke_width=1, stroke_fill="black")
                    for dx in range(-12, 15, 2):
                        x_pixel = left + (X_HALF_WIDTH + dx) * SCALE
                        colour = "cyan" if dx == 0 else "yellow"
                        draw.line((x_pixel, panel_top, x_pixel, panel_top + 9), fill=colour)
                        if dx % 4 == 0:
                            draw.text((x_pixel - 4, panel_top + 9), str(dx), fill=colour,
                                      stroke_width=1, stroke_fill="black")
                    y_pixel = panel_top + Z_HALF_WIDTH * SCALE
                    draw.line((left, y_pixel, left + 10, y_pixel), fill="cyan")
                    draw.line((left + width - 10, y_pixel, left + width, y_pixel), fill="cyan")
            with (out / f"kerb-review-{offset // 12 + 1}.jpg").open("xb") as output:
                sheet.save(output, quality=95)


def build_register(stations, controls, output):
    positions = {row["profile_id"]: row for row in controls}
    if len(positions) != len(controls) or set(positions) != {row["profile_id"] for row in stations}:
        raise ValueError("Kerb controls must have one row for each Ocean Drive profile")
    rows = []
    for station in stations:
        x = float(station["x_m"])
        control = positions[station["profile_id"]]
        dx_2023 = control["shift_x_2023_m"]
        dx_2025 = control["shift_x_2025_m"]
        represented_centerline = station["profile_id"] != "sb-01"
        rows.append({
            "profile_id": station["profile_id"],
            "street": station["street"],
            "z_m": station["z_m"],
            "prior_station_zero_x_m": station["x_m"],
            "prior_implied_centerline_x_m": f"{x - 5.5:.2f}" if represented_centerline else "",
            "curb_x_2023_m": f"{x + float(dx_2023):.2f}" if dx_2023 else "",
            "curb_x_2025_m": f"{x + float(dx_2025):.2f}" if dx_2025 else "",
            "shift_x_2023_m": dx_2023,
            "shift_x_2025_m": dx_2025,
            "offset_from_implied_centerline_2023_m": f"{5.5 + float(dx_2023):.2f}" if dx_2023 and represented_centerline else "",
            "offset_from_implied_centerline_2025_m": f"{5.5 + float(dx_2025):.2f}" if dx_2025 and represented_centerline else "",
            "working_position_allowance_m": control["working_position_allowance_m"],
            "edge_status": control["edge_status"],
            "notes": control["notes"],
            "prior_centerline_context_url": station["station_zero_source_url"],
            "ortho_2023_source_url": NOAA_URL,
            "ortho_2025_source_url": NAIP_URL,
        })
    with output.open("x", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prior_csv", type=Path)
    mode = parser.add_subparsers(dest="mode", required=True)
    render = mode.add_parser("render")
    render.add_argument("noaa", type=Path)
    render.add_argument("naip", type=Path)
    render.add_argument("output_dir", type=Path)
    build = mode.add_parser("build")
    build.add_argument("controls", type=Path)
    build.add_argument("output", type=Path)
    args = parser.parse_args()
    stations = [
        row for row in read_controls(args.prior_csv)
        if row["station_m"] == "0" and row["station_zero_source_url"].startswith("https://www.openstreetmap.org/")
    ]
    if args.mode == "render":
        review_crops(stations, args.noaa, args.naip, args.output_dir)
    else:
        build_register(stations, read_controls(args.controls), args.output)


if __name__ == "__main__":
    main()
