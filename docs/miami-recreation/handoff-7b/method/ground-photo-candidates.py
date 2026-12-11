#!/usr/bin/env python3
"""Print candidate metadata for manual review of open Miami street imagery."""

import argparse
import datetime
import json
import math
import os
import urllib.parse
import urllib.request


def get_json(url, parameters, token=None):
    request = urllib.request.Request(
        f"{url}?{urllib.parse.urlencode(parameters)}",
        headers={"User-Agent": "MiamiResearchHandoff/7b"},
    )
    if token:
        request.add_header("Authorization", f"OAuth {token}")
    with urllib.request.urlopen(request, timeout=35) as response:
        return json.load(response)


def bounding_box(lat, lon, radius):
    dlat = radius / 111_320
    dlon = dlat / math.cos(math.radians(lat))
    return f"{lon - dlon},{lat - dlat},{lon + dlon},{lat + dlat}"


def mapillary_locations(lat, lon, radius, date, token):
    result = get_json(
        "https://graph.mapillary.com/images",
        {
            "bbox": bounding_box(lat, lon, radius),
            "start_captured_at": f"{date}T00:00:00Z",
            "fields": "id,captured_at,computed_geometry,computed_compass_angle,creator,is_pano",
            "limit": 750,
        },
        token,
    )
    return result["data"]


def kartaview_locations(lat, lon, radius):
    result = get_json(
        "https://api.kartaview.org/2.0/photo/",
        {"lat": lat, "lng": lon, "radius": radius, "itemsPerPage": 100},
    )
    return result["result"]["data"]


def panoramax_locations(lat, lon, radius, date):
    result = get_json(
        "https://api.panoramax.xyz/api/search",
        {"bbox": bounding_box(lat, lon, radius), "limit": 1000},
    )
    return [
        item for item in result["features"]
        if item["properties"]["datetime"][:10] >= date.isoformat()
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("provider", choices=("kartaview", "mapillary", "mapillary-image", "panoramax"))
    parser.add_argument("coords", nargs="*", type=float, metavar="COORDINATE")
    parser.add_argument("--radius", type=int, default=450, help="Radius in metres")
    parser.add_argument("--since", type=datetime.date.fromisoformat, default=datetime.date(2021, 1, 1))
    parser.add_argument("--image-id")
    args = parser.parse_args()

    token = os.getenv("MAPILLARY_CLIENT_TOKEN")
    if args.provider.startswith("mapillary") and not token:
        parser.error("Set MAPILLARY_CLIENT_TOKEN to your Mapillary API read token")

    if args.provider == "mapillary-image":
        if not args.image_id or not args.image_id.isdigit():
            parser.error("--image-id is required for mapillary-image")
        data = get_json(
            f"https://graph.mapillary.com/{args.image_id}",
            {"fields": "id,captured_at,thumb_2048_url,computed_geometry,computed_compass_angle,creator,is_pano"},
            token,
        )
    else:
        if len(args.coords) != 2:
            parser.error("Give latitude and longitude as decimal degrees")
        lat, lon = args.coords
        if args.provider == "mapillary":
            data = mapillary_locations(lat, lon, args.radius, args.since, token)
        elif args.provider == "panoramax":
            data = panoramax_locations(lat, lon, args.radius, args.since)
        else:
            data = [
                row for row in kartaview_locations(lat, lon, args.radius)
                if (row.get("shotDate") or "")[:10] >= args.since.isoformat()
            ]

    print(json.dumps(data, indent=2))


if __name__ == "__main__":
    main()
