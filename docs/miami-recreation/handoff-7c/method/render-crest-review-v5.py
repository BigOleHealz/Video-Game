#!/usr/bin/env python3
"""Render local review crops for measured step candidates and flagged low reaches."""

import argparse
import csv
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
import rasterio
from rasterio.windows import from_bounds
from shapely.geometry import shape

PROJECT = Path(__file__).resolve().parents[2]
ORIGIN_E = 587042.3982486561
ORIGIN_N = 2851015.7623790684
IMAGE_WIDTH = 330
IMAGE_HEIGHT = 360
NOAA = 'https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/'
NAIP = 'https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif'


def draw_crop(row, line, trace, datasets):
    centre = line.interpolate(0.5, normalized=True)
    view_radius = max(14.5, line.length / 2 + 8)
    for dataset, project, name, source, date in datasets:
        easting, northing = project.transform(ORIGIN_E + centre.x, ORIGIN_N - centre.y)
        west, south = easting - view_radius, northing - view_radius
        east, north = easting + view_radius, northing + view_radius
        if not (dataset.bounds.left <= west and east <= dataset.bounds.right
                and dataset.bounds.bottom <= south and north <= dataset.bounds.top):
            continue
        window = from_bounds(west, south, east, north, dataset.transform)
        raw = dataset.read([1, 2, 3], window=window, out_shape=(3, IMAGE_WIDTH, IMAGE_WIDTH))
        image = Image.new('RGB', (IMAGE_WIDTH, IMAGE_HEIGHT), 'black')
        image.paste(Image.fromarray(raw.transpose(1, 2, 0)), (0, IMAGE_HEIGHT - IMAGE_WIDTH))
        canvas = ImageDraw.Draw(image)
        canvas.text((3, 2), row['baseline_edge_id'], fill='white')
        canvas.text((3, 16), f'{date}  {2*view_radius:.0f} m wide  {name}', fill='white')

        def pixel(coords):
            x, z = coords
            e, n = project.transform(ORIGIN_E + x, ORIGIN_N - z)
            return ((e - west) * IMAGE_WIDTH / (east - west),
                    IMAGE_HEIGHT - IMAGE_WIDTH + (north - n) * IMAGE_WIDTH / (north - south))

        canvas.line([pixel(coords) for coords in line.coords], fill='#fff540', width=2)
        if trace:
            samples = [pixel(coords) for coords in trace]
            canvas.line(samples, fill='#fd405b', width=2)
            for x, y in samples:
                canvas.ellipse((x - 2, y - 2, x + 2, y + 2), outline='#ff626b', width=1)
            midpoint = (float(row['parent_start_m']) + float(row['parent_end_m'])) / 2
            tangent = (np.array(line.interpolate(midpoint + 0.7).coords[0])
                       - np.array(line.interpolate(midpoint - 0.7).coords[0]))
            normal = np.array([-tangent[1], tangent[0]]) / np.linalg.norm(tangent)
            landward = normal * int(row['landward_normal_sign'])
            anchor = np.array(trace[len(trace) // 2])
            canvas.line([pixel(anchor), pixel(anchor + 2 * landward)], fill='#4efdf9', width=2)
        return image, source, date
    return None, '', ''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--noaa', type=Path, action='append', default=[])
    parser.add_argument('--naip', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--include-unmeasured', action='store_true')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    datasets = []
    for path in args.noaa + ([args.naip] if args.naip else []):
        dataset = rasterio.open(path)
        project = Transformer.from_crs(26917, dataset.crs, always_xy=True)
        source, date = (NAIP, '2025-11-17') if path == args.naip else (NOAA + path.name, '2023-10-21')
        datasets.append((dataset, project, path.name, source, date))
    baseline = PROJECT / 'handoff-5c/water/seawall-crests-additions-v3.geojson'
    geometries = {feature['id']: shape(feature['geometry'])
                  for feature in json.loads(baseline.read_text())['features']}
    images = []
    with args.input.open(newline='') as reader, (args.out / 'image-index.csv').open('x', newline='') as index:
        writer = csv.writer(index, lineterminator='\n')
        writer.writerow(['baseline_edge_id', 'source_url', 'capture_date'])
        for row in csv.DictReader(reader):
            if row['status'] not in {'candidate', 'measured'} and not args.include_unmeasured:
                continue
            trace = json.loads(row['trace_local_xz']) if row['trace_local_xz'] else []
            image, source, date = draw_crop(row, geometries[row['baseline_edge_id']], trace, datasets)
            if image is not None:
                images.append(image)
            writer.writerow([row['baseline_edge_id'], source, date])
    for number, start in enumerate(range(0, len(images), 12), 1):
        sheet = Image.new('RGB', (IMAGE_WIDTH * 4, IMAGE_HEIGHT * 3), 'black')
        for i, image in enumerate(images[start:start + 12]):
            sheet.paste(image, (IMAGE_WIDTH * (i % 4), IMAGE_HEIGHT * (i // 4)))
        sheet.save(args.out / f'review-{number:03}.jpg', quality=92)
    for dataset, *_ in datasets:
        dataset.close()


if __name__ == '__main__':
    main()
