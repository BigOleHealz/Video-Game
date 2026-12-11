#!/usr/bin/env python3
"""Extract OSM-provenance building records only from Overture STAC's matching Parquet files."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen

import fsspec
import pyarrow.compute as pc
import pyarrow.parquet as pq

BBOX = (-80.180, 25.773, -80.145, 25.796)
COLLECTION = "https://stac.overturemaps.org/2026-11-18.0/buildings/building/collection.json"


def fetch_json(url):
    with urlopen(url, timeout=30) as response:
        print(f"{response.status}\t{url}", file=sys.stderr)
        return json.load(response)


def intersects(bounds):
    west, south, east, north = BBOX
    return bounds[0] <= east and bounds[2] >= west and bounds[1] <= north and bounds[3] >= south


def select_partition_rows(url):
    west, south, east, north = BBOX
    fs = fsspec.filesystem("https", skip_instance_cache=True)
    with fs.open(url, block_size=256 * 1024) as stream:
        pq_file = pq.ParquetFile(stream)
        meta = pq_file.metadata
        paths = [meta.schema.column(i).path for i in range(meta.num_columns)]
        indexes = [paths.index(f"bbox.{col}") for col in ("xmin", "ymin", "xmax", "ymax")]
        result = []
        for i in range(meta.num_row_groups):
            row_group = meta.row_group(i)
            stats = [row_group.column(index).statistics for index in indexes]
            if all(s and s.has_min_max for s in stats):
                bounds = [stats[0].min, stats[1].min, stats[2].max, stats[3].max]
                if not intersects(bounds):
                    continue
            rows = pq_file.read_row_group(i, columns=["id", "bbox", "sources", "height"])
            bbox = rows.column("bbox")
            subset_mask = pc.and_(
                pc.and_(pc.less_equal(pc.struct_field(bbox, "xmin"), east),
                        pc.greater_equal(pc.struct_field(bbox, "xmax"), west)),
                pc.and_(pc.less_equal(pc.struct_field(bbox, "ymin"), north),
                        pc.greater_equal(pc.struct_field(bbox, "ymax"), south)),
            )
            eligible = {}
            for index, row in zip(pc.indices_nonzero(subset_mask).to_pylist(), rows.filter(subset_mask).to_pylist()):
                sources = [source for source in (row["sources"] or []) if source["property"] == ""]
                if sources and all(s["dataset"] == "OpenStreetMap" for s in sources):
                    eligible[index] = row
            if not eligible:
                continue
            geometries = pq_file.read_row_group(i, columns=["geometry"]).column("geometry")
            for index, row in eligible.items():
                row["geometry_wkb"] = geometries[index].as_py().hex()
                result.append(row)
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    collection = fetch_json(COLLECTION)
    links = [link["href"] for link in collection["links"] if link["rel"] == "item"]
    extents = collection["extent"]["spatial"]["bbox"][1:]
    if len(extents) != len(links):
        raise ValueError("Overture STAC partition extents no longer match the item list")
    urls = []
    for extent, link in zip(extents, links):
        if intersects(extent):
            item = fetch_json(link)
            if not intersects(item["bbox"]):
                raise ValueError(f"Unexpected STAC item extent in {link}")
            url = item["assets"]["aws"]["href"]
            with urlopen(Request(url, headers={"Range": "bytes=0-3"}), timeout=30) as response:
                if response.read(4) != b"PAR1":
                    raise ValueError(f"Invalid GeoParquet header in {url}")
                print(f"{response.status}\t{url}", file=sys.stderr)
            urls.append(url)
    with ThreadPoolExecutor(max_workers=4) as executor:
        result = [row for rows in executor.map(select_partition_rows, urls) for row in rows]
    args.out.write_text(json.dumps(result))
    print(f"{len(result)} OSM-provenance records from {len(urls)} partitions")


if __name__ == "__main__":
    main()
