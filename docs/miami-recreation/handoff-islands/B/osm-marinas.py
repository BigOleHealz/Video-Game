"""Build the new marina pier lengths and label points from OSM API map XML."""

import argparse
import csv
from pathlib import Path
from xml.etree import ElementTree

from shapely.geometry import LineString, Polygon


from frame import ORIGIN_E, ORIGIN_N, lonlat_to_local


SOURCE_DATE = "2026-12-11"
MARINA_BOXES = {
    "fisher": "-80.145,25.751,-80.126,25.769",
    "watson": "-80.184,25.778,-80.162,25.791",
    "rickenbacker": "-80.179,25.739,-80.167,25.752",
    "sea-isle": "-80.188,25.788,-80.177,25.799",
    "sunset": "-80.149,25.788,-80.138,25.802",
}
PIERS = {
    "fisher-main": ("fisher", [117906006]),
    "fisher-vanderbilt": ("fisher", [150766900, 960129553, 960129554, 960129555, 960129556]),
    "watson-yacht-club": ("watson", [117926308, 117926323, 117929439, 587828101, 587828102]),
    "watson-outboard": ("watson", [117926312, 117926329]),
    "rickenbacker": ("rickenbacker", [
        117933930, 117933934, 117933947, 117933949, 117933954, 336294645, 336294646,
        336335280, 336335281, 336335284, 336335286, 336335288, 336335289, 336335291,
        336335292, 336335293, 336335302,
    ]),
    "sea-isle": ("sea-isle", [
        263075238, 263075239, 263075244, 263075245, 263075247, 263075248,
        263075250, 263075251, 263075253, 263075254, 354105214,
    ]),
    "sunset-harbour": ("sunset", [263233258, 263233259, 263233260, 263233261, 263233262, 263233263]),
}
ANCHORS = {
    "rickenbacker": ("rickenbacker", 117933964),
    "sunset-harbour": ("sunset", 76692192),
}


def load_map(path):
    root = ElementTree.parse(path).getroot()
    nodes = {}
    for node in root.findall("node"):
        x, z = lonlat_to_local(float(node.attrib["lon"]), float(node.attrib["lat"]))
        nodes[node.attrib["id"]] = (ORIGIN_E + x, ORIGIN_N - z)
    ways = {way.attrib["id"]: way for way in root.findall("way")}
    return nodes, ways


def read_way(scene, way_id):
    nodes, ways = scene
    way = ways[str(way_id)]
    tags = {tag.attrib["k"]: tag.attrib["v"] for tag in way.findall("tag")}
    coords = [nodes[n.attrib["ref"]] for n in way.findall("nd")]
    return way, tags, coords


def measurements(scenes):
    for marina_id, (area, way_ids) in PIERS.items():
        for way_id in way_ids:
            way, tags, coords = read_way(scenes[area], way_id)
            if tags.get("man_made") != "pier" or coords[0] == coords[-1]:
                raise ValueError(f"OSM way {way_id} is no longer a pier centreline")
            line = LineString(coords)
            yield make_row(
                marina_id, area, way_id, way, tags.get("name", ""), line.centroid,
                "pier_centreline_length", line.length,
                "Length of entire projected OSM way. One way can include more than one dock leg.",
                "Mapping and survey error unquantified",
            )

    for marina_id, (area, way_id) in ANCHORS.items():
        way, tags, coords = read_way(scenes[area], way_id)
        if tags.get("leisure") != "marina" or coords[0] != coords[-1]:
            raise ValueError(f"OSM way {way_id} is no longer a marina polygon")
        point = Polygon(coords).representative_point()
        yield make_row(
            marina_id, area, way_id, way, tags.get("name", ""), point,
            "marina_label_position", None,
            "Interior point of projected OSM marina outline. Intended for placing a label.",
            "Outline accuracy unquantified; point is a label anchor",
        )


def make_row(marina_id, area, way_id, way, name, point, metric, value, method, uncertainty):
    return {
        "row_mode": "delta",
        "marina_id": marina_id,
        "metric": metric,
        "osm_way_id": way_id,
        "osm_version": way.attrib.get("version", ""),
        "osm_edit_utc": way.attrib.get("timestamp", ""),
        "name": name,
        "value": f"{value:.1f}" if value is not None else f"{point.x - ORIGIN_E:.2f} {ORIGIN_N - point.y:.2f}",
        "unit": "m",
        "datum": "N/A vertical; packet-local NAD83 / UTM 17N (EPSG:26917)",
        "x_m": f"{point.x - ORIGIN_E:.2f}",
        "z_m": f"{ORIGIN_N - point.y:.2f}",
        "uncertainty": uncertainty,
        "method": method,
        "source_url": f"https://api.openstreetmap.org/api/0.6/map?bbox={MARINA_BOXES[area]}",
        "retrieval_date": SOURCE_DATE,
        "license": "ODbL 1.0; © OpenStreetMap contributors",
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("cache_dir", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    scenes = {area: load_map(args.cache_dir / f"osm-{area}.raw") for area in MARINA_BOXES}
    rows = list(measurements(scenes))
    with args.output.open("x", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
