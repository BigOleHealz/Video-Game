"""Count visually reviewed 2025 PortMiami cargo storage pads."""

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

from shapely.geometry import Point, shape


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prior_port_geojson", type=Path)
    parser.add_argument("review_csv", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    prior = json.loads(args.prior_port_geojson.read_text())
    envelope = next(feature for feature in prior["features"] if feature["id"] == "port-container-yard")
    yard = shape(envelope["geometry"])
    imagery_url = envelope["properties"]["geometry_source_url"]
    by_sector = Counter()
    features = []
    ids = set()
    with args.review_csv.open(newline="") as source:
        for row in csv.DictReader(source):
            if row["group_id"] in ids or row["status"] not in {"counted", "uncertain"}:
                raise ValueError(f"Invalid block review row {row}")
            ids.add(row["group_id"])
            coordinates = [float(row["x_m"]), float(row["z_m"])]
            distance = yard.distance(Point(coordinates))
            if distance > 100:
                raise ValueError(f"Storage observation outside review area {row['group_id']}")
            by_sector[row["visual_sector"], row["status"]] += 1
            features.append({
                "type": "Feature",
                "id": row["group_id"],
                "geometry": {"type": "Point", "coordinates": coordinates},
                "properties": {
                    "kind": "container_storage_group_observation",
                    "parent_4c_id": envelope["id"],
                    "observed_date": "2025-11-17",
                    "basis": "estimated_from_orthophoto",
                    "source_url": imagery_url,
                    "status": row["status"],
                    "visual_sector": row["visual_sector"],
                    "distance_outside_4c_envelope_m": round(distance, 1),
                    "notes": row["note"],
                },
            })

    data = {
        "type": "FeatureCollection",
        "metadata": {
            "coordinate_frame": prior["metadata"]["coordinate_frame"],
            "parent_4c_id": envelope["id"],
            "observation_date": "2025-11-17",
            "distinct_visible_storage_groups": sum(count for (_, status), count in by_sector.items() if status == "counted"),
            "uncertain_groups_excluded": sum(count for (_, status), count in by_sector.items() if status == "uncertain"),
            "groups_by_sector": {
                sector: {status: by_sector[sector, status] for status in ("counted", "uncertain")}
                for sector in ("west", "middle", "east")
            },
            "source_url": imagery_url,
            "notes": "Manual count of distinct visible container storage runs with through-aisle separation. Points are review anchors. Yard configuration has an observation date and the operator block inventory remains open.",
        },
        "features": features,
    }
    with args.output.open("x") as target:
        json.dump(data, target, indent=2)
        target.write("\n")


if __name__ == "__main__":
    main()
