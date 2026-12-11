#!/usr/bin/env python3
"""Rebuild the island building delta and roof measurements from a local source cache."""
import argparse
import csv
from functools import lru_cache
import json
from pathlib import Path
from urllib.parse import urlencode

import laspy
import numpy as np
from rasterio.features import shapes
from rasterio.transform import Affine
import shapely
from shapely.geometry import MultiPolygon, Polygon, box, mapping, shape
from shapely.ops import polygonize
from shapely.strtree import STRtree

ISLANDS = {
    "biscayne-island": (-80.1794622, 25.7891700, -80.1715588, 25.7912914),
    "san-marco": (-80.1710559, 25.7893804, -80.1657865, 25.7915362),
    "san-marino": (-80.1641687, 25.7879276, -80.1617350, 25.7935150),
    "di-lido": (-80.1603522, 25.7861818, -80.1576745, 25.7956487),
    "rivo-alto": (-80.1563222, 25.7877454, -80.1538045, 25.7944475),
    "belle-isle": (-80.1504066, 25.7890808, -80.1457337, 25.7929504),
    "star-island": (-80.1525524, 25.7739510, -80.1487386, 25.7811672),
}
TARGETS = {
    "ot-w192036286": "star-island",
    "ot-w602074291": "palm-island",
    "ot-r8388014": "hibiscus-island",
    "ot-w192461631": "belle-isle",
}
AS_OF = "2026-12-11"
OVERTURE_COLLECTION = "https://stac.overturemaps.org/2026-11-18.0/buildings/building/collection.json"
NOAA_METADATA = "https://www.fisheries.noaa.gov/inport/item/76028"
NOAA_LICENSE = "CC0 1.0, NOAA Office for Coastal Management"
OSM_LICENSE = "ODbL 1.0, © OpenStreetMap contributors"
OSM_MAP = "https://api.openstreetmap.org/api/0.6/map.json"
DATUM = "NAVD88/GEOID18"
SHIFT = (0.25, 0.75)
FRAME = "Packet-local [x,z] metres. x=E−587042.3982486561, z=2851015.7623790684−N, NAD83 / UTM 17N EPSG:26917"


def read_json(path):
    return json.loads(path.read_text())


def write_csv(path, rows):
    with path.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def polygons(geometry):
    if geometry.geom_type == "Polygon":
        return [geometry] if geometry.area > 0 else []
    if geometry.geom_type in ("MultiPolygon", "GeometryCollection"):
        return [part for item in geometry.geoms for part in polygons(item)]
    return []


def packet_shapes(asset):
    offset_x, offset_z = asset["meta"]["frame"]["miamiOrigin"]

    def local(ring):
        return [(x - offset_x, z - offset_z) for x, z in ring]

    for rec in asset["items"]:
        polygon = Polygon(local(rec["outline"]), [local(ring) for ring in rec.get("holes", [])])
        valid = shapely.make_valid(polygon)
        if valid.area > 0:
            yield rec, valid


def osm_map_url(bbox):
    return OSM_MAP + "?" + urlencode({"bbox": ",".join(f"{v:.7f}" for v in bbox)}, safe=",")


def osm_buildings(osm_map, lonlat_to_local):
    """Resolve closed ways and multipolygon outer/inner ways from the OSM map response."""
    elements = osm_map["elements"]
    nodes = {rec["id"]: (rec["lon"], rec["lat"]) for rec in elements if rec["type"] == "node"}
    way_records = {rec["id"]: rec for rec in elements if rec["type"] == "way"}
    member_ways = set()

    def coords(way):
        keys = way["nodes"]
        if len(keys) < 2 or any(key not in nodes for key in keys):
            return None
        lon, lat = zip(*(nodes[key] for key in keys))
        return list(zip(*lonlat_to_local(np.asarray(lon), np.asarray(lat))))

    for relation in elements:
        tags = relation.get("tags", {})
        if relation["type"] != "relation" or tags.get("building", "no") == "no":
            continue
        pairs = [m for m in relation["members"] if m["type"] == "way"]
        if not pairs or any(m["ref"] not in way_records for m in pairs):
            continue
        rings = {}
        for role in ("outer", "inner"):
            lines = []
            for member in pairs:
                if member["role"] == role or (role == "outer" and not member["role"]):
                    points = coords(way_records[member["ref"]])
                    if points is not None:
                        lines.append(shapely.LineString(points))
            rings[role] = list(polygonize(lines))
        if not rings["outer"]:
            continue
        geometry = shapely.union_all(rings["outer"]).difference(shapely.union_all(rings["inner"]))
        if geometry.area > 0:
            member_ways.update(m["ref"] for m in pairs)
            yield f"r{relation['id']}", geometry, tags

    for way_id, rec in way_records.items():
        tags = rec.get("tags", {})
        if tags.get("building", "no") == "no" or way_id in member_ways:
            continue
        points = coords(rec)
        if points and len(points) >= 4 and points[0] == points[-1]:
            geometry = shapely.make_valid(Polygon(points))
            if geometry.area > 0:
                yield f"w{way_id}", geometry, tags


def clean_polygon(geometry):
    parts = polygons(geometry)
    return MultiPolygon(parts) if len(parts) > 1 else parts[0]


class Lidar:
    def __init__(self, index, frame, paths):
        self.frame = frame
        self.index = index
        self.paths = paths

    def url(self, name):
        return self.index["base"] + name + ".copc.laz"

    def names(self, bounds):
        x0, z0, x1, z1 = bounds
        e0, n0 = self.frame.local_to_utm(x0, z1)
        e1, n1 = self.frame.local_to_utm(x1, z0)
        return [name for name, (a, b, c, d) in self.index["tiles"].items()
                if a <= e1 and c >= e0 and b <= n1 and d >= n0]

    @lru_cache(maxsize=4)
    def tile(self, name):
        path = next((root / f"{name}.copc.laz" for root in self.paths
                     if (root / f"{name}.copc.laz").is_file()), None)
        if path is None:
            raise FileNotFoundError(self.url(name))
        las = laspy.read(path)
        c = np.asarray(las.classification)
        mask = (c == 2) | (c == 6)
        x, z = self.frame.utm_to_local(np.asarray(las.x)[mask], np.asarray(las.y)[mask])
        return np.column_stack((x, z, np.asarray(las.z)[mask], c[mask]))

    def points(self, bounds, classes=(2, 6)):
        x0, z0, x1, z1 = bounds
        tiles = []
        for name in self.names(bounds):
            tile = self.tile(name)
            x, z, _, c = tile.T
            keep = (x >= x0) & (x <= x1) & (z >= z0) & (z <= z1) & np.isin(c, classes)
            if np.any(keep):
                tiles.append(tile[keep])
        return np.concatenate(tiles) if tiles else np.empty((0, 4))


def sample_heights(lidar, asset_records, overture, source_dir):
    for rec, polygon in asset_records:
        if rec["id"] not in TARGETS:
            continue
        sample = shapely.affinity.translate(polygon, *SHIFT)
        candidate = lidar.points(sample.buffer(30).bounds)
        x, z, y, c = candidate.T
        inset = sample.buffer(-2)
        roof_mask = (c == 6) & shapely.contains_xy(inset, x, z)
        roof = y[roof_mask]
        band = sample.buffer(12).difference(sample.buffer(3))
        ground = y[(c == 2) & shapely.contains_xy(band, x, z)]
        if len(ground) < 10:
            band = sample.buffer(30).difference(sample.buffer(12))
            ground = y[(c == 2) & shapely.contains_xy(band, x, z)]
        inner_ground = y[(c == 2) & shapely.contains_xy(inset, x, z)]
        cells = np.unique(np.floor(np.column_stack((x[roof_mask], z[roof_mask]))), axis=0)
        coverage = min(1, len(cells) / max(1, inset.area))
        status = "measured" if len(roof) >= 20 and len(ground) >= 10 and coverage >= 0.35 else "unmeasured"
        ground_below = float(np.median(ground)) if len(ground) >= 10 else None
        roof_p90 = float(np.percentile(roof, 90)) if len(roof) >= 20 else None
        height = round(roof_p90 - ground_below, 2) if status == "measured" else status
        roof_iqr = float(np.subtract(*np.percentile(roof, [75, 25]))) if len(roof) >= 20 else None
        ground_iqr = float(np.subtract(*np.percentile(ground, [75, 25]))) if len(ground) >= 10 else None
        uncertainty = "unmeasured"
        if status == "measured":
            shift_roofs = []
            for dx, dz in [(0, 0), (-.75, 0), (.75, 0), (0, -.75), (0, .75)]:
                alt = shapely.affinity.translate(inset, dx, dz)
                hits = y[(c == 6) & shapely.contains_xy(alt, x, z)]
                if len(hits) >= 20:
                    shift_roofs.append(float(np.percentile(hits, 90)))
            shift_spread = max(abs(p - roof_p90) for p in shift_roofs)
            uncertainty = f"{max(.10, ground_iqr / 2 + shift_spread):.2f} m allowance (local ground IQR and registration sensitivity)"
        centre = polygon.representative_point()
        osm_id = rec["osm"]
        osm_type = "way" if osm_id[0] == "w" else "relation"
        osm_url = f"https://api.openstreetmap.org/api/0.6/{osm_type}/{osm_id[1:]}/full.json"
        tagged_height = next((element["tags"].get("height")
                              for element in read_json(source_dir / f"osm-{TARGETS[rec['id']].split('-')[0]}.json")["elements"]
                              if element["type"] == osm_type and str(element["id"]) == osm_id[1:]), None)
        overture_row = overture.get(osm_id)
        overture_height_sources = ([s["dataset"] for s in overture_row["sources"]
                                    if s["property"] == "/properties/height"] if overture_row else [])
        yield {
            "building_id": rec["id"], "island": TARGETS[rec["id"]], "status": status,
            "value": height, "unit": "m above exterior ground",
            "datum": DATUM, "uncertainty": uncertainty,
            "x_m": round(centre.x, 2), "z_m": round(centre.y, 2),
            "roof_p90_navd88_m": f"{roof_p90:.2f}" if roof_p90 is not None else "",
            "ground_p50_navd88_m": f"{ground_below:.2f}" if ground_below is not None else "",
            "roof_returns": len(roof), "ground_returns": len(ground),
            "roof_iqr_m": f"{roof_iqr:.2f}" if roof_iqr is not None else "",
            "ground_iqr_m": f"{ground_iqr:.2f}" if ground_iqr is not None else "",
            "roof_support_fraction": round(coverage, 3),
            "interior_class2_returns": len(inner_ground),
            "interior_class2_p50_navd88_m": round(float(np.median(inner_ground)), 2) if len(inner_ground) else "",
            "existing_roof_m": rec["roofM"], "existing_ground_navd88_m": rec.get("groundNavd88", ""),
            "method": "NOAA 2021 class 6 P90 at least 2 m inside shipped footprint, minus class 2 P50 from exterior band",
            "source_url": NOAA_METADATA,
            "osm_check_url": osm_url,
            "osm_height_tag": tagged_height or "not published",
            "overture_check_url": OVERTURE_COLLECTION,
            "overture_height_m": overture_row["height"] if overture_row else "",
            "overture_height_source": " | ".join(overture_height_sources) or "not published",
            "tile_urls": " ".join(lidar.url(name) for name in lidar.names(sample.buffer(30).bounds)),
            "retrieved": AS_OF, "license": NOAA_LICENSE,
        }


def novel(geometry, known_bank, clearance=0.0):
    if known_bank is None:
        return True
    tree = known_bank
    for index in tree.query(geometry.buffer(max(0.1, clearance))):
        known = tree.geometries[index]
        overlap = known.intersection(geometry).area
        if overlap / min(geometry.area, known.area) >= 0.10:
            return False
        if clearance and known.distance(geometry) < clearance:
            return False
    return True


def lidar_footprints(lidar, island, known_tree):
    roof = lidar.points(island.bounds, classes=(6,))
    x, z, y, _ = roof.T
    keep = shapely.contains_xy(island, x, z)
    x, z, y = x[keep], z[keep], y[keep]
    min_x, min_z, max_x, max_z = island.bounds
    x0, z0 = np.floor([min_x, min_z]).astype(int)
    nx, nz = np.ceil([max_x - x0, max_z - z0]).astype(int)
    ix, iz = np.floor(x - x0).astype(int), np.floor(z - z0).astype(int)
    counts = np.zeros((nz, nx), dtype=np.uint32)
    np.add.at(counts, (iz, ix), 1)
    occupied = counts >= 2
    # Fill a single empty cell bracketed by occupied cells on both horizontal axes.
    solid = occupied.copy()
    solid[1:-1, 1:-1] |= (
        occupied[1:-1, :-2] & occupied[1:-1, 2:]
        & occupied[:-2, 1:-1] & occupied[2:, 1:-1]
    )
    land = island.buffer(-1.0)
    ground_points = lidar.points(island.bounds, classes=(2,))
    gx, gz, gy, _ = ground_points.T
    transform = Affine.translation(x0, z0)
    for raw, _ in shapes(solid.astype("uint8"), mask=solid, transform=transform):
        observed = shape(raw)
        if observed.area < 65:
            continue
        simplified = observed.simplify(0.9, preserve_topology=True)
        if not land.covers(simplified) or not novel(simplified, known_tree, clearance=2.0):
            continue
        with np.errstate(divide="ignore", invalid="ignore"):
            rect = shapely.oriented_envelope(simplified)
        if rect.geom_type != "Polygon" or not np.isfinite(rect.area) or rect.area <= 0:
            continue
        coords = list(rect.exterior.coords)
        shortest = min(shapely.distance(shapely.Point(a), shapely.Point(b)) for a, b in zip(coords, coords[1:]))
        if shortest < 4 or simplified.area / rect.area < .50:
            continue
        return_mask = shapely.contains_xy(simplified, x, z)
        vals = y[return_mask]
        if len(vals) < max(40, simplified.area):
            continue
        band = simplified.buffer(12).difference(simplified.buffer(3))
        near = gy[shapely.contains_xy(band, gx, gz)]
        if len(near) < 20:
            continue
        ground = float(np.median(near))
        med = float(np.median(vals))
        if not 2.5 < med - ground < 30:
            continue
        yield simplified, len(vals), lidar.names(simplified.bounds)


def feature(geometry, properties):
    local = shapely.set_precision(clean_polygon(geometry), 0.01)
    return {"type": "Feature", "geometry": mapping(local), "properties": properties}


def collect_delta(lidar, shoreline, asset_records, source_dir, overture):
    sea = box(*lidar.frame.SEA_LOCAL)
    overture_points = []
    for osm_id, row in overture.items():
        point = shapely.from_wkb(bytes.fromhex(row["geometry_wkb"])).representative_point()
        x, z = lidar.frame.lonlat_to_local(point.x, point.y)
        overture_points.append((osm_id, shapely.Point(x, z)))
    result = []
    coverage = []
    for label, bbox in ISLANDS.items():
        island = shoreline[label]
        osm = read_json(source_dir / f"map-{label}.json")
        baseline = [(rec, geometry) for rec, geometry in asset_records
                    if island.covers(geometry.representative_point())]
        known_ids = {rec.get("osm") for rec, _ in asset_records}
        known_geometries = [geometry for _, geometry in baseline]
        baseline_tree = STRtree(known_geometries)
        overture_ids = {osm_id for osm_id, p in overture_points if island.covers(p)}
        osm_count = 0
        new_osm = []
        osm_geometries = []
        for osm_id, geometry, tags in osm_buildings(osm, lidar.frame.lonlat_to_local):
            if not island.covers(geometry.representative_point()):
                continue
            osm_count += 1
            osm_geometries.append(geometry)
            if osm_id in known_ids or not novel(geometry, baseline_tree):
                continue
            new_osm.append(feature(geometry, {
                "id": f"osm-{osm_id}", "island": label,
                "value": round(geometry.area, 2), "unit": "m² (plan area)",
                "datum": "none (plan only)", "uncertainty": "shape accuracy not published",
                "method": "Current OpenStreetMap building polygon, spatial and OSM-ID deduplication against asset",
                "source_url": osm_map_url(bbox),
                "source_element": osm_id, "building_tag": tags["building"],
                "overture_release": "2026-11-18.0" if osm_id in overture_ids else None,
                "overture_source_url": OVERTURE_COLLECTION if osm_id in overture_ids else None,
                "inside_shipping_extent": sea.covers(geometry.representative_point()),
                "retrieved": AS_OF, "license": OSM_LICENSE,
            }))
        envelope_tree = STRtree(known_geometries + osm_geometries)
        new_lidar = []
        for geometry, sample_count, tiles in lidar_footprints(lidar, island, envelope_tree):
            point = geometry.representative_point()
            new_lidar.append(feature(geometry, {
                "id": f"lidar-2021-{label}-{point.x:.2f}-{point.y:.2f}", "island": label,
                "value": round(geometry.area, 2), "unit": "m² (roof plan proxy)",
                "datum": "none (plan only)",
                "uncertainty": "1 m cells; eaves, occlusion, age and wall alignment unmeasured",
                "method": "Contiguous NOAA 2021 class-6 roof support, absent from installed and live OSM outlines",
                "class_6_returns": sample_count,
                "inside_shipping_extent": sea.covers(point),
                "source_url": NOAA_METADATA,
                "tiles": [lidar.url(name) for name in tiles],
                "retrieved": AS_OF, "license": NOAA_LICENSE,
            }))
        print(label, "baseline", len(baseline), "live OSM", osm_count, "new OSM", len(new_osm),
              "new NOAA roof proxies", len(new_lidar), flush=True)
        coverage.append({
            "island": label, "baseline_buildings": len(baseline), "live_osm_buildings": osm_count,
            "overture_osm_buildings": len(overture_ids),
            "new_osm": len(new_osm), "new_noaa_roof_proxies": len(new_lidar),
            "new_inside_shipping_extent": sum(f["properties"]["inside_shipping_extent"] for f in new_osm + new_lidar),
            "value": len(new_osm) + len(new_lidar), "unit": "polygons",
            "datum": "none (count)", "uncertainty": "no estimate of full inventory completeness",
            "method": "Representative point inside NOAA CUSP island ring, deduplicated against shipping baseline",
            "source_url": osm_map_url(bbox), "secondary_source_url": NOAA_METADATA, "overture_source_url": OVERTURE_COLLECTION, "retrieved": AS_OF,
            "license": f"{OSM_LICENSE}; {NOAA_LICENSE}",
        })
        result.extend(new_osm + new_lidar)
    return coverage, result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--overture", type=Path, required=True)
    parser.add_argument("--tiles", type=Path, nargs="+", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    import sys
    tools_dir = args.repo / "tools/miami/py"
    sys.path.insert(0, str(tools_dir))
    import frame

    lidar = Lidar(read_json(tools_dir / "lidar-tiles.json"), frame, args.tiles)
    packet = args.repo / "docs/miami-recreation/data/islands/island-boundaries.geojson"
    shoreline = {feat["properties"]["id"]: shape(feat["geometry"]) for feat in read_json(packet)["features"]}
    asset_records = list(packet_shapes(read_json(args.repo / "assets/miami/buildings.json")))
    overture = {
        next(s["record_id"].split("@")[0] for s in row["sources"] if s["property"] == ""): row
        for row in read_json(args.overture)
    }
    args.out.mkdir(parents=True, exist_ok=True)
    write_csv(args.out / "building-heights-delta.csv",
              list(sample_heights(lidar, asset_records, overture, args.source_dir)))
    coverage, result = collect_delta(lidar, shoreline, asset_records, args.source_dir, overture)
    write_csv(args.out / "footprint-coverage.csv", coverage)
    output = {
        "type": "FeatureCollection", "frame": FRAME,
        "horizontal_crs_note": "Uses the repository's local metric GeoJSON convention, with local [x,z] instead of lon/lat.",
        "features": result,
    }
    (args.out / "building-footprints-delta.geojson").write_text(json.dumps(output, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
