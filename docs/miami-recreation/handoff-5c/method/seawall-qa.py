#!/usr/bin/env python3
"""Validate the replacement and sample invariants and print shoreline counts."""
import argparse
import collections
import json
from pathlib import Path

from shapely.geometry import Point, shape

NONWALL = {"beach", "mangrove", "natural", "riprap"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("product", type=Path)
    args = parser.parse_args()
    old = json.loads(args.baseline.read_text())
    new = json.loads(args.product.read_text())
    assert args.product.stat().st_size < 25_000_000
    assert new["metadata"]["coordinate_frame"] == old["metadata"]["coordinate_frame"]
    old_edges = {f["id"]: f for f in old["features"]}
    assert len({f["id"] for f in new["features"]}) == len(new["features"])
    replacements = [f["properties"]["replaces"] for f in new["features"]]
    assert sorted(edge for edge in replacements if edge) == sorted(old_edges)
    counts = collections.Counter()
    lengths = collections.Counter()
    areas = collections.defaultdict(collections.Counter)
    for f in new["features"]:
        p = f["properties"]
        reach = shape(f["geometry"])
        assert f["id"] == p["edge_id"]
        assert reach.geom_type == "LineString" and reach.is_valid and reach.length > 0
        assert abs(reach.length - p["length_m"]) < .02, f["id"]
        assert p["confidence"] in {"low", "med", "high"}
        source = old_edges.get(p["replaces"])
        if source:
            assert f["geometry"] == source["geometry"]
        height = p["crest_m_navd88"]
        group = p["basis"] if height is not None else "nonwall" if p["type"] in NONWALL else "open"
        areas[p["area"]][group] += 1
        counts[group] += 1
        lengths[group] += reach.length
        if p["crest_review_5c"] == "measure":
            previous = "previous_null" if source["properties"]["crest_m_navd88"] is None else "previous_proxy"
            counts[previous] += 1
            lengths[previous] += reach.length
            assert p["crest_p05_m"] <= height <= p["crest_p95_m"]
            assert p["uncertainty_m"] in (.15, .20)
            assert p["survey_year"] == 2021 and p["lidar_tiles"]
            assert len(p["crest_samples_5c"]) >= 2
            for station in p["crest_samples_5c"]:
                marker = Point(station["x"], station["z"])
                assert marker.distance(reach) < 7
                assert station["n"] >= 9
                assert station["p05"] <= station["height"] <= station["p95"]
                assert station["p95"] - station["p05"] <= .161
        if p["type"] in NONWALL:
            assert height is None, f["id"]
        for field in ("cap_width_m", "railing", "face_material"):
            if p[field] is not None:
                provenance = "cap_width" if field == "cap_width_m" else field
                assert p[f"{provenance}_source_url"]
                counts[field] += 1
    for key in sorted(counts):
        print(f"{key:18} {counts[key]:4}  {lengths[key]:9.2f} m")
    for area in sorted(areas):
        print(area, dict(areas[area]))


if __name__ == "__main__":
    main()
