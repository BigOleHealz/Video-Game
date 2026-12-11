"""Draw local-grid overlays on source imagery in a scratch directory."""

import argparse
import csv
from pathlib import Path

import rasterio
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

from marina_positions import ORIGIN_EASTING, ORIGIN_NORTHING


def review_window(source, box, scale, points, path):
    x, z, x1, z1 = box
    window_bounds = (
        ORIGIN_EASTING + x, ORIGIN_NORTHING - z1,
        ORIGIN_EASTING + x1, ORIGIN_NORTHING - z,
    )
    rows = round((z1 - z) * scale)
    cols = round((x1 - x) * scale)
    with rasterio.open(source) as ortho:
        with WarpedVRT(ortho, crs="EPSG:26917", resampling=Resampling.bilinear) as projected:
            window = from_bounds(*window_bounds, transform=projected.transform)
            bands = projected.read(
                [1, 2, 3], window=window, out_shape=(3, rows, cols),
                resampling=Resampling.bilinear,
            )
    image = Image.fromarray(bands.transpose(1, 2, 0))
    draw = ImageDraw.Draw(image)
    for tick in range(x, x1):
        if tick % 25 == 0:
            draw.text(((tick - x) * scale + 1, 3), str(tick),
                      fill="yellow", stroke_width=1, stroke_fill="black")
    for tick in range(z, z1):
        if tick % 25 == 0:
            draw.text((1, (tick - z) * scale + 1), str(tick),
                      fill="yellow", stroke_width=1, stroke_fill="black")
    for row in points:
        px = (float(row["x_m"]) - x) * scale
        py = (float(row["z_m"]) - z) * scale
        if 0 <= px < cols and 0 <= py < rows:
            draw.ellipse((px - 5, py - 5, px + 5, py + 5), outline="red", width=2)
            draw.text((px + 6, py), f"{row['marina_id']} {row['position_role']}",
                      fill="yellow", stroke_width=1, stroke_fill="black")
    with path.open("xb") as target:
        image.save(target, format="JPEG", quality=95)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--east-naip", required=True)
    parser.add_argument("--west-naip", required=True)
    parser.add_argument("--position-controls", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    with args.position_controls.open(newline="") as source:
        points = list(csv.DictReader(source))

    args.output_dir.mkdir(parents=True, exist_ok=True)
    review_window(args.west_naip, (-9880, -1580, -9300, -1160), 2, points,
                  args.output_dir / "upstream-marinas-review.jpg")
    review_window(args.east_naip, (-5650, 590, -5250, 1230), 1.7, points,
                  args.output_dir / "brickell-key-review.jpg")
    review_window(args.east_naip, (-4790, -1120, -4350, -720), 2, points,
                  args.output_dir / "x44-naip-review.jpg")


if __name__ == "__main__":
    main()
