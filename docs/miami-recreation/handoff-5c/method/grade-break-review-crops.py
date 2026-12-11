#!/usr/bin/env python3
"""Render local evidence crops with grade-interface stations over source imagery."""
import argparse
import json
import math
from pathlib import Path

import rasterio
from PIL import Image, ImageDraw
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.windows import from_bounds


def crop(feature, frame, ortho):
    local = feature["geometry"]["coordinates"]
    transform = Transformer.from_crs(frame["crs"], ortho.crs, always_xy=True)
    x, y = transform.transform(
        [frame["utm_origin_easting_m"] + p[0] for p in local],
        [frame["utm_origin_northing_m"] - p[1] for p in local],
    )
    span = max(17, max(x) - min(x) + 10, max(y) - min(y) + 10)
    left = (min(x) + max(x) - span) / 2
    top = (min(y) + max(y) + span) / 2
    window = from_bounds(left, top - span, left + span, top, ortho.transform)
    width, height = 270, 270
    values = ortho.read(
        [1, 2, 3], window=window, out_shape=(3, height, width),
        boundless=True, resampling=Resampling.bilinear,
    )
    panel = Image.fromarray(values.transpose(1, 2, 0))
    draw = ImageDraw.Draw(panel)
    points = [((e - left) / span * width, (top - n) / span * height) for e, n in zip(x, y)]
    draw.line(points, fill="#1d1718", width=5)
    draw.line(points, fill="#ddff70", width=2)
    for px, py in points:
        draw.ellipse((px - 2, py - 2, px + 2, py + 2), fill="#fff4d5", outline="#19171c")
    draw.rectangle((0, height - 23, width, height), fill="#16181e")
    draw.text((7, height - 18), feature["id"], fill="#ffffff")
    return panel


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geojson", type=Path)
    parser.add_argument("noaa_ortho", type=Path)
    parser.add_argument("naip_ortho", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = json.loads(args.geojson.read_text())
    features = data["features"]
    columns = 4
    sheet = Image.new("RGB", (270 * columns, 270 * math.ceil(len(features) / columns)), "#16181e")
    with rasterio.open(args.noaa_ortho) as noaa, rasterio.open(args.naip_ortho) as naip:
        for i, feature in enumerate(features):
            image = naip if feature["properties"]["imagery_date"] == "2025-11-17" else noaa
            panel = crop(feature, data["metadata"]["coordinate_frame"], image)
            sheet.paste(panel, (270 * (i % columns), 270 * (i // columns)))
    with args.output.open("xb") as file:
        sheet.save(file, format="PNG")


if __name__ == "__main__":
    main()
