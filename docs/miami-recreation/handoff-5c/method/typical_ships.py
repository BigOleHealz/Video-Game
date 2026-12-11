"""Rebuild source-linked ship appearance estimates from 4c and image controls."""

import argparse
import csv
from pathlib import Path
from statistics import median

from PIL import Image, ImageOps


def load_image(image_dir, asset):
    with Image.open(image_dir / f"ship-{asset}.source") as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
    height = round(image.height * 800 / image.width)
    return image.resize((800, height), Image.Resampling.LANCZOS)


def swatch(image, x_text, y_text):
    x, y = int(x_text), int(y_text)
    patch = image.crop((x - 1, y - 1, x + 2, y + 2))
    channels = (int(median(channel.tobytes())) for channel in patch.split())
    return "#" + "".join(f"{channel:02X}" for channel in channels)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prior_csv", type=Path)
    parser.add_argument("controls", type=Path)
    parser.add_argument("image_dir", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    estimates = {}
    with args.controls.open(newline="") as source:
        for row in csv.DictReader(source):
            ship_class = row["typical_ship_class"]
            if ship_class in estimates:
                raise ValueError(f"Duplicate control class {ship_class}")
            profile = load_image(args.image_dir, row["profile_asset"])
            left, right, top_x, top_y, water_y = (
                int(row[key])
                for key in ("min_hull_x", "max_hull_x", "top_x", "top_y", "waterline_y")
            )
            if not (0 < left < top_x < right < profile.width):
                raise ValueError(f"Profile x controls outside hull for {ship_class}")
            if not (0 < top_y < water_y < profile.height):
                raise ValueError(f"Profile y controls outside image for {ship_class}")
            visible_height = float(row["scale_length_m"]) * (water_y - top_y) / (right - left)

            palette = load_image(args.image_dir, row["palette_asset"])
            colours = [
                swatch(palette, row[f"{part}_x"], row[f"{part}_y"])
                for part in ("base", "trim", "outlet")
                if row[f"{part}_x"]
            ]
            estimates[ship_class] = {
                "air_draft_m": round(visible_height),
                "funnel_colours_hex": "|".join(colours),
                "representative_vessel": row["vessel"],
                "air_draft_basis": "estimated_from_visible_waterline_and_loa",
                "air_draft_uncertainty_m": row["height_uncertainty_m"],
                "air_draft_top_object": row["top_object"],
                "air_draft_profile_note": row["profile_note"],
                "air_draft_source_url": row["profile_page_url"],
                "air_draft_image_url": row["profile_asset_url"],
                "air_draft_scale_length_m": row["scale_length_m"],
                "air_draft_scale_source_url": row["scale_length_source_url"],
                "funnel_colour_basis": "estimated_photo_srgb",
                "funnel_colour_parts": row["palette_materials"],
                "funnel_colour_source_url": row["palette_page_url"],
                "funnel_colour_image_url": row["palette_asset_url"],
            }

    with args.prior_csv.open(newline="") as source:
        original = csv.DictReader(source)
        original_headers = original.fieldnames
        rows = [row | estimates[row["typical_ship_class"]] for row in original]
    additional_headers = [name for name in rows[0] if name not in original_headers]
    with args.output.open("x", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=original_headers + additional_headers)
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
